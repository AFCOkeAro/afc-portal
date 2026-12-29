import tls from 'node:tls'

/**
 * Minimal IMAP-over-TLS reader for the bounce mailbox (Dec 2026).
 *
 * Only the commands the bounce poller needs are implemented: LOGIN, SELECT,
 * SEARCH ALL and per-message FETCH BODY.PEEK[]. Bodies are read without
 * changing their flags so the mailbox remains the audit trail.
 */
export interface ImapBounceConfig {
  host: string
  port: number
  user: string
  password: string
  mailbox: string
  limit: number
}

export function bounceImapConfigFromEnv(): ImapBounceConfig | null {
  const env = process.env
  const host = String(
    env.NUXT_IMAP_HOST || env.NUXT_SMTP_HOST || env.EMAIL_SMTP_HOST || '',
  ).trim()
  const user = String(
    env.NUXT_IMAP_USER || env.NUXT_SMTP_USER || env.EMAIL_SMTP_USER || '',
  ).trim()
  const password = String(
    env.NUXT_IMAP_PASSWORD || env.NUXT_SMTP_PASSWORD || env.EMAIL_SMTP_PASSWORD || '',
  ).trim()
  if (!host || !user || !password) return null
  const port = Number(env.NUXT_IMAP_PORT || 993)
  const mailbox = String(env.NUXT_BOUNCE_MAILBOX || 'Failed Message').trim()
  const limit = Math.max(
    1,
    Math.min(500, Number(env.NUXT_BOUNCE_MAILBOX_LIMIT || 250) || 250),
  )
  return {
    host,
    port: Number.isFinite(port) ? port : 993,
    user,
    password,
    mailbox: mailbox || 'Failed Message',
    limit,
  }
}

function quoteImap(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

class ImapTlsSession {
  private socket: tls.TLSSocket
  private buffer = Buffer.alloc(0)
  private waiters: Array<() => void> = []
  private failure: Error | null = null
  private closed = false
  private tagSequence = 0

  constructor(
    host: string,
    port: number,
    private timeoutMs = 30_000,
  ) {
    this.socket = tls.connect({
      host,
      port,
      servername: host,
      rejectUnauthorized: true,
    })
    this.socket.setTimeout(timeoutMs, () => {
      this.fail(new Error('IMAP mailbox timed out'))
    })
    this.socket.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk])
      this.wake()
    })
    this.socket.on('error', (error: Error) => {
      this.fail(error)
    })
    this.socket.on('close', () => {
      this.closed = true
      this.wake()
    })
  }

  async connect(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('IMAP connect timed out')),
        this.timeoutMs,
      )
      this.socket.once('secureConnect', () => {
        clearTimeout(timer)
        resolve()
      })
      this.socket.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
    })
    const greeting = await this.readLine()
    if (!/^\* OK\b/i.test(greeting)) {
      throw new Error(`IMAP greeting refused: ${greeting.slice(0, 160)}`)
    }
  }

  private wake(): void {
    const pending = this.waiters
    this.waiters = []
    for (const resolve of pending) resolve()
  }

  private fail(error: Error): void {
    if (!this.failure) this.failure = error
    this.wake()
  }

  private async waitForData(): Promise<void> {
    if (this.buffer.length > 0 || this.failure || this.closed) return
    await new Promise<void>((resolve) => this.waiters.push(resolve))
  }

  private async ensureData(): Promise<void> {
    await this.waitForData()
    if (this.failure) throw this.failure
    if (this.closed && this.buffer.length === 0) {
      throw new Error('IMAP connection closed')
    }
  }

  private async readLine(): Promise<string> {
    while (true) {
      const index = this.buffer.indexOf('\r\n')
      if (index >= 0) {
        const line = this.buffer.subarray(0, index).toString('utf8')
        this.buffer = this.buffer.subarray(index + 2)
        return line
      }
      await this.ensureData()
    }
  }

  private async readExact(size: number): Promise<Buffer> {
    while (this.buffer.length < size) await this.ensureData()
    const bytes = Buffer.from(this.buffer.subarray(0, size))
    this.buffer = this.buffer.subarray(size)
    return bytes
  }

  private nextTag(): string {
    this.tagSequence += 1
    return `A${this.tagSequence}`
  }

  private async simpleCommand(command: string): Promise<string[]> {
    const tag = this.nextTag()
    this.socket.write(`${tag} ${command}\r\n`)
    const untagged: string[] = []
    while (true) {
      const line = await this.readLine()
      if (line.startsWith(`${tag} `)) {
        if (!/\bOK\b/i.test(line)) {
          throw new Error(`IMAP ${command.split(' ')[0]} failed: ${line.slice(0, 180)}`)
        }
        return untagged
      }
      if (line.startsWith('* ')) untagged.push(line)
    }
  }

  private async fetchMessage(sequence: string): Promise<Buffer | null> {
    const tag = this.nextTag()
    this.socket.write(`${tag} FETCH ${sequence} (BODY.PEEK[])\r\n`)
    let body: Buffer | null = null
    while (true) {
      const line = await this.readLine()
      if (line.startsWith(`${tag} `)) {
        if (!/\bOK\b/i.test(line)) {
          throw new Error(`IMAP FETCH failed: ${line.slice(0, 180)}`)
        }
        return body
      }
      const marker = /\{(\d+)\}\s*$/.exec(line)
      if (marker) {
        body = await this.readExact(Number(marker[1]))
      }
    }
  }

  async login(user: string, password: string): Promise<void> {
    await this.simpleCommand(`LOGIN ${quoteImap(user)} ${quoteImap(password)}`)
  }

  async selectMailbox(mailbox: string): Promise<void> {
    await this.simpleCommand(`SELECT ${quoteImap(mailbox)}`)
  }

  async searchAll(): Promise<string[]> {
    const lines = await this.simpleCommand('SEARCH ALL')
    const ids: string[] = []
    for (const line of lines) {
      if (!/^\* SEARCH\b/i.test(line)) continue
      for (const part of line
        .replace(/^\* SEARCH\b/i, '')
        .trim()
        .split(/\s+/)) {
        if (/^\d+$/.test(part)) ids.push(part)
      }
    }
    return ids
  }

  async fetchSequences(sequences: string[]): Promise<Buffer[]> {
    const out: Buffer[] = []
    for (const sequence of sequences) {
      const raw = await this.fetchMessage(sequence)
      if (raw) out.push(raw)
    }
    return out
  }

  async logout(): Promise<void> {
    try {
      const tag = this.nextTag()
      this.socket.write(`${tag} LOGOUT\r\n`)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1500)
        this.socket.once('close', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    } catch {
      // Best effort.
    }
    this.socket.destroy()
  }
}

export async function fetchImapBounceMessages(
  config: ImapBounceConfig,
): Promise<Buffer[]> {
  const session = new ImapTlsSession(config.host, config.port)
  try {
    await session.connect()
    await session.login(config.user, config.password)
    await session.selectMailbox(config.mailbox)
    const ids = await session.searchAll()
    const selected = ids.slice(-config.limit)
    if (selected.length === 0) return []
    return await session.fetchSequences(selected)
  } finally {
    await session.logout().catch(() => undefined)
  }
}
