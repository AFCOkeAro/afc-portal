import { createHash } from 'node:crypto'
import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { bounceImapConfigFromEnv, fetchImapBounceMessages } from './imap-mailbox'

/**
 * Email bounce handling (Dec 2026).
 *
 * Outbound mail bounces arrive in the events@ mailbox's "Failed Message"
 * folder as Mail Delivery Subsystem "Failed to deliver message" notices.
 * These helpers parse/classify those notices, flag the person account and
 * add the address to communication_suppressions on the first hard bounce.
 * Mailbox-full (quota) bounces and delay warnings are deliberately NOT
 * suppressed because they are temporary; the operator asked to stop on the
 * first bounce "aside inbox full".
 */

export type EmailBounceType = 'hard' | 'mailbox_full' | 'soft'

export interface EmailBounceClassification {
  isBounce: boolean
  bounceType: EmailBounceType
  shouldSuppress: boolean
  recipientEmails: string[]
  smtpCode: string | null
  reason: string
}

export interface EmailSendBlock {
  blocked: boolean
  reason: 'email_bounced' | 'email_suppressed' | null
}

export interface ParsedRawEmail {
  headers: Record<string, string>
  textParts: string[]
  text: string
  subject: string
  from: string
  messageId: string | null
}

function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

/** Same canonical hash shape as communication-resend.suppressionHashesFor. */
export function emailSuppressionHash(email: string): string {
  return `sha256:${sha256Hex(
    String(email ?? '')
      .trim()
      .toLowerCase(),
  )}`
}

function normalizeEmail(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

function decodeQuotedPrintable(value: string): string {
  const withoutSoftBreaks = value.replace(/=\r?\n/g, '')
  const bytes: number[] = []
  for (let i = 0; i < withoutSoftBreaks.length; i += 1) {
    const char = withoutSoftBreaks[i]!
    if (char === '=' && /^[0-9a-f]{2}$/i.test(withoutSoftBreaks.slice(i + 1, i + 3))) {
      bytes.push(parseInt(withoutSoftBreaks.slice(i + 1, i + 3), 16))
      i += 2
    } else {
      bytes.push(char.charCodeAt(0) & 0xff)
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

function decodeEncodedWords(value: string): string {
  return String(value ?? '').replace(
    /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g,
    (_match, charset: string, encoding: string, text: string) => {
      try {
        if (encoding.toLowerCase() === 'b') {
          return Buffer.from(text, 'base64').toString(
            /utf-?8/i.test(charset) ? 'utf8' : 'latin1',
          )
        }
        return decodeQuotedPrintable(text.replace(/_/g, ' '))
      } catch {
        return text
      }
    },
  )
}

function parseHeaders(headerText: string): Record<string, string> {
  const headers: Record<string, string> = {}
  const unfolded = headerText.replace(/\r?\n[ \t]+/g, ' ')
  for (const line of unfolded.split(/\r?\n/)) {
    const index = line.indexOf(':')
    if (index <= 0) continue
    const key = line.slice(0, index).trim().toLowerCase()
    const value = line.slice(index + 1).trim()
    if (!key) continue
    headers[key] = headers[key] ? `${headers[key]} ${value}` : value
  }
  return headers
}

function splitHeaderBody(raw: Buffer): { headerText: string; body: Buffer } {
  const latin = raw.toString('latin1')
  const crlf = latin.indexOf('\r\n\r\n')
  if (crlf >= 0) {
    return {
      headerText: latin.slice(0, crlf),
      body: raw.subarray(crlf + 4),
    }
  }
  const lf = latin.indexOf('\n\n')
  if (lf >= 0) {
    return {
      headerText: latin.slice(0, lf),
      body: raw.subarray(lf + 2),
    }
  }
  return { headerText: latin, body: Buffer.alloc(0) }
}

interface MimePart {
  textParts: string[]
  htmlParts: string[]
}

function decodeTransferBody(body: Buffer, encoding: string): string {
  const normalized = encoding.toLowerCase().trim()
  if (normalized === 'base64') {
    return Buffer.from(body.toString('ascii').replace(/\s+/g, ''), 'base64').toString(
      'utf8',
    )
  }
  if (normalized === 'quoted-printable') {
    return decodeQuotedPrintable(body.toString('latin1'))
  }
  return body.toString('utf8')
}

function parseMimePart(raw: Buffer, depth = 0): MimePart {
  const out: MimePart = { textParts: [], htmlParts: [] }
  if (depth > 6 || raw.length === 0) return out
  const { headerText, body } = splitHeaderBody(raw)
  const headers = parseHeaders(headerText)
  const contentTypeHeader = headers['content-type'] ?? 'text/plain'
  const contentType =
    contentTypeHeader.split(';')[0]?.trim().toLowerCase() || 'text/plain'
  if (contentType.startsWith('multipart/')) {
    const boundaryMatch = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(
      contentTypeHeader,
    )
    const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2] ?? ''
    if (!boundary) return out
    const pieces = body.toString('latin1').split(`--${boundary}`)
    for (const piece of pieces.slice(1)) {
      if (piece.startsWith('--')) break
      const cleaned = piece.replace(/^\r?\n/, '').replace(/\r?\n$/, '')
      if (!cleaned.trim()) continue
      const child = parseMimePart(Buffer.from(cleaned, 'latin1'), depth + 1)
      out.textParts.push(...child.textParts)
      out.htmlParts.push(...child.htmlParts)
    }
    return out
  }
  const decoded = decodeTransferBody(body, headers['content-transfer-encoding'] ?? '')
  if (contentType === 'text/plain') out.textParts.push(decoded)
  else if (contentType === 'text/html') out.htmlParts.push(decoded)
  return out
}

function stripHtml(value: string): string {
  return value
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Parse enough MIME to read plain-text bounce notices from the mailbox. */
export function parseRawEmail(raw: Buffer | string): ParsedRawEmail {
  const buffer = typeof raw === 'string' ? Buffer.from(raw, 'utf8') : raw
  const { headerText } = splitHeaderBody(buffer)
  const headers = parseHeaders(headerText)
  const part = parseMimePart(buffer)
  const textParts = [
    ...part.textParts,
    ...part.htmlParts.map(stripHtml).filter((value) => value.trim() !== ''),
  ]
  return {
    headers,
    textParts,
    text: textParts.join('\n'),
    subject: decodeEncodedWords(headers.subject ?? ''),
    from: decodeEncodedWords(headers.from ?? ''),
    messageId: headers['message-id'] ? headers['message-id'].replace(/^<|>$/g, '') : null,
  }
}

const MAILBOX_FULL_RE =
  /\b(?:mailbox|inbox)\s+(?:is\s+)?(?:full|over\s+(?:quota|storage)?|quota\s+exceeded)\b|\bmailbox\s+quota\b|\bquota\s+exceeded\b|\bover\s+quota\b|\binsufficient\s+(?:storage|space)\b|\bexceeded\s+storage\s+allocation\b|\bnot\s+enough\s+(?:storage|space)\b|\bmailbox\s+has\s+exceeded\b|\buser\s+(?:is\s+)?over\s+(?:the\s+)?quota\b|\b(?:4\.2\.2|5\.2\.2)\b/i

const DELAY_RE =
  /(?:warning:\s*)?delay(?:ed)?\s+in\s+message\s+delivery|delivery\s+(?:is\s+)?delayed|message\s+delivery\s+delayed/i

const FAILURE_TEXT_RE =
  /could not be delivered|failed to deliver|message could not be delivered|undeliver|address not found|mailbox not found|rejected command|delivery failure|mail delivery failed|permanent error/i

const SENDER_BOUNCE_RE = /mailer-daemon|postmaster|mail delivery subsystem/i

const SUBJECT_BOUNCE_RE =
  /failed to deliver|undeliver|delivery failure|delivery status notification|returned mail|mail delivery failed|failure notice|could not deliver/i

function extractRecipientEmails(text: string): string[] {
  const out = new Set<string>()
  const add = (value: string) => {
    const email = normalizeEmail(value.replace(/^[<"']+|[>"',;]+$/g, ''))
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return
    if (email.startsWith('mailer-daemon@') || email.startsWith('postmaster@')) return
    if (email === 'events@afcokearo.org') return
    out.add(email)
  }
  for (const match of text.matchAll(/<([A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,})>/gi)) {
    if (match[1]) add(match[1])
  }
  for (const pattern of [
    /Final-Recipient:\s*rfc822;\s*<?([^\s>]+)>?/gi,
    /Original-Recipient:\s*rfc822;\s*<?([^\s>]+)>?/gi,
    /X-Failed-Recipients:\s*<?([^\s,>]+)>?/gi,
    /Your message to\s+<?([^\s>]+@[^\s>]+)>?\s+couldn'?t be delivered/gi,
  ]) {
    for (const match of text.matchAll(pattern)) {
      if (match[1]) add(match[1])
    }
  }
  return [...out]
}

function extractSmtpCode(text: string): string | null {
  const withCode = /\bwith code\s+([245]\d{2})\b/i.exec(text)
  if (withCode?.[1]) return withCode[1]
  const enhanced = /\b([245]\d{2})\s*\([0-9]\.[0-9]+\.[0-9]+\)/.exec(text)
  if (enhanced?.[1]) return enhanced[1]
  const code = /\b([245]\d{2})\b/.exec(text)
  return code?.[1] ?? null
}

function bounceReasonSnippet(text: string, recipient: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const recipientLine = lines.find((line) => line.toLowerCase().includes(recipient))
  const snippet = recipientLine ?? lines.slice(0, 4).join(' ')
  return snippet.replace(/\s+/g, ' ').trim().slice(0, 500)
}

/**
 * Classify a mail delivery notice. Delay warnings are not bounces; mailbox
 * full is a bounce to log but never suppresses; everything else permanent
 * suppresses on the first notice.
 */
export function classifyEmailBounce(input: {
  subject?: string | null
  from?: string | null
  textParts?: string[]
  body?: string | null
}): EmailBounceClassification {
  const textParts = (input.textParts ?? []).filter(Boolean)
  if (textParts.length === 0 && input.body) textParts.push(String(input.body))
  const subject = String(input.subject ?? '')
  const from = String(input.from ?? '')
  const bounceText =
    textParts.find((part) => FAILURE_TEXT_RE.test(part)) ?? textParts.join('\n')
  const combined = `${subject}\n${bounceText}`
  const recipientEmails = extractRecipientEmails(bounceText)

  if (
    DELAY_RE.test(subject) &&
    !/could not be delivered|failed to deliver|undeliver/i.test(bounceText)
  ) {
    return {
      isBounce: false,
      bounceType: 'soft',
      shouldSuppress: false,
      recipientEmails: [],
      smtpCode: null,
      reason: 'delivery_delay',
    }
  }

  const isBounce =
    recipientEmails.length > 0 &&
    (SENDER_BOUNCE_RE.test(from) ||
      SUBJECT_BOUNCE_RE.test(subject) ||
      FAILURE_TEXT_RE.test(bounceText))
  if (!isBounce) {
    return {
      isBounce: false,
      bounceType: 'soft',
      shouldSuppress: false,
      recipientEmails: [],
      smtpCode: null,
      reason: 'not_a_bounce',
    }
  }

  const mailboxFull = MAILBOX_FULL_RE.test(combined)
  const bounceType: EmailBounceType = mailboxFull ? 'mailbox_full' : 'hard'
  const smtpCode = extractSmtpCode(bounceText)
  const reason = bounceReasonSnippet(bounceText, recipientEmails[0] ?? '')
  return {
    isBounce: true,
    bounceType,
    shouldSuppress: bounceType === 'hard',
    recipientEmails,
    smtpCode,
    reason,
  }
}

export interface RecordEmailBounceInput {
  messageKey: string
  recipientEmails: string[]
  bounceType: EmailBounceType
  shouldSuppress: boolean
  smtpCode?: string | null
  reason?: string | null
}

export interface RecordEmailBounceResult {
  duplicate: boolean
  matchedPeople: number
  suppressionCreated: boolean
}

function serverTokenFor(event: H3Event): string {
  return String(useRuntimeConfig(event).directusServerToken ?? '')
}

/** Flag matching people + add the email suppression once per bounce message. */
export async function recordEmailBounce(
  event: H3Event,
  input: RecordEmailBounceInput,
): Promise<RecordEmailBounceResult> {
  const serverToken = serverTokenFor(event)
  if (!serverToken)
    return { duplicate: false, matchedPeople: 0, suppressionCreated: false }
  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/email_bounce_events',
    {
      accessToken: serverToken,
      query: {
        filter: { message_key: { _eq: input.messageKey } },
        fields: 'id',
        limit: 1,
      },
    },
  ).catch(() => null)
  if (existing?.data && existing.data.length > 0) {
    return { duplicate: true, matchedPeople: 0, suppressionCreated: false }
  }

  const now = new Date().toISOString()
  let matchedPeople = 0
  let suppressionCreated = false
  let firstPersonId: string | null = null
  const uniqueRecipients = [
    ...new Set(input.recipientEmails.map(normalizeEmail).filter(Boolean)),
  ]
  if (input.shouldSuppress) {
    for (const recipient of uniqueRecipients) {
      const people = await directusFetch<{
        data: Array<{
          id: string
          email?: string | null
          email_bounced_at?: string | null
        }>
      }>(event, '/items/people', {
        accessToken: serverToken,
        query: {
          filter: { email: { _icontains: recipient } },
          fields: 'id,email,email_bounced_at',
          limit: 20,
        },
      }).catch(() => ({
        data: [] as Array<{
          id: string
          email?: string | null
          email_bounced_at?: string | null
        }>,
      }))
      for (const person of people.data ?? []) {
        if (normalizeEmail(person.email) !== recipient) continue
        await directusFetch(
          event,
          `/items/people/${encodeURIComponent(String(person.id))}`,
          {
            method: 'PATCH',
            accessToken: serverToken,
            body: {
              email_bounced: true,
              email_bounced_at: person.email_bounced_at ?? now,
              email_bounce_type: input.bounceType,
              email_bounce_code: input.smtpCode ?? null,
              email_bounce_reason: (input.reason ?? '').slice(0, 500) || null,
              email_bounce_address: recipient,
            },
          },
        ).catch(() => null)
        matchedPeople += 1
        if (!firstPersonId) firstPersonId = String(person.id)
      }

      const hash = emailSuppressionHash(recipient)
      const existingSuppression = await directusFetch<{
        data: Array<{ id: string }>
      }>(event, '/items/communication_suppressions', {
        accessToken: serverToken,
        query: {
          filter: { contact_hash: { _eq: hash }, channel: { _eq: 'email' } },
          fields: 'id',
          limit: 1,
        },
      }).catch(() => ({ data: [] as Array<{ id: string }> }))
      if (!existingSuppression.data?.[0]) {
        await directusFetch(event, '/items/communication_suppressions', {
          method: 'POST',
          accessToken: serverToken,
          body: {
            contact_hash: hash,
            channel: 'email',
            reason: 'invalid_contact',
            source: 'tick',
          },
        }).catch(() => null)
        suppressionCreated = true
      }
    }
  }

  try {
    await directusFetch(event, '/items/email_bounce_events', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        message_key: input.messageKey,
        recipient_email: uniqueRecipients.join(', ') || null,
        bounce_type: input.bounceType,
        should_suppress: input.shouldSuppress,
        smtp_code: input.smtpCode ?? null,
        reason: (input.reason ?? '').slice(0, 500) || null,
        matched_person: firstPersonId,
        matched_people: matchedPeople,
        suppression_created: suppressionCreated,
      },
    })
  } catch {
    return { duplicate: true, matchedPeople, suppressionCreated }
  }
  return { duplicate: false, matchedPeople, suppressionCreated }
}

interface EmailBlockCacheEntry {
  blocked: boolean
  reason: 'email_bounced' | 'email_suppressed' | null
}

/** True when a recipient is flagged bounced or has an email suppression row. */
export async function isEmailBlockedForSend(
  event: H3Event,
  email: string | null | undefined,
): Promise<EmailSendBlock> {
  const normalized = normalizeEmail(email)
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return { blocked: false, reason: null }
  }
  const serverToken = serverTokenFor(event)
  if (!serverToken) return { blocked: false, reason: null }
  const context = event.context as Record<string, unknown>
  const cache =
    (context.__afcEmailBlockCache as Map<string, EmailBlockCacheEntry> | undefined) ??
    new Map<string, EmailBlockCacheEntry>()
  context.__afcEmailBlockCache = cache
  const cached = cache.get(normalized)
  if (cached) return cached

  const hash = emailSuppressionHash(normalized)
  let result: EmailBlockCacheEntry = { blocked: false, reason: null }
  try {
    const [suppressed, people] = await Promise.all([
      directusFetch<{ data: Array<{ id: string; reason?: string | null }> }>(
        event,
        '/items/communication_suppressions',
        {
          accessToken: serverToken,
          query: {
            filter: {
              contact_hash: { _eq: hash },
              channel: { _in: ['email', 'all'] },
            },
            fields: 'id,reason',
            limit: 1,
          },
        },
      ).catch(() => ({ data: [] as Array<{ id: string; reason?: string | null }> })),
      directusFetch<{
        data: Array<{
          id: string
          email?: string | null
          email_bounced?: boolean | null
          email_bounce_address?: string | null
        }>
      }>(event, '/items/people', {
        accessToken: serverToken,
        query: {
          filter: { email: { _icontains: normalized } },
          fields: 'id,email,email_bounced,email_bounce_address',
          limit: 20,
        },
      }).catch(() => ({
        data: [] as Array<{
          id: string
          email?: string | null
          email_bounced?: boolean | null
          email_bounce_address?: string | null
        }>,
      })),
    ])
    if (suppressed.data?.[0]) {
      result = { blocked: true, reason: 'email_suppressed' }
    } else {
      const bounced = (people.data ?? []).find((person) => {
        if (normalizeEmail(person.email) !== normalized) return false
        if (person.email_bounced !== true) return false
        const bouncedAddress = normalizeEmail(person.email_bounce_address)
        return !bouncedAddress || bouncedAddress === normalized
      })
      if (bounced) result = { blocked: true, reason: 'email_bounced' }
    }
  } catch {
    result = { blocked: false, reason: null }
  }
  cache.set(normalized, result)
  return result
}

export async function assertEmailAllowedForSend(
  event: H3Event,
  email: string | null | undefined,
): Promise<void> {
  const block = await isEmailBlockedForSend(event, email)
  if (!block.blocked) return
  throw createError({
    statusCode: 409,
    statusMessage:
      'This email address is flagged as bounced or suppressed — update the email before sending.',
    data: { code: block.reason ?? 'email_suppressed' },
  })
}

export interface EmailBounceSyncOptions {
  dry?: boolean
  limit?: number
}

export interface EmailBounceSyncSummary {
  configured: boolean
  messages: number
  bounces: number
  hard: number
  mailboxFull: number
  duplicates: number
  suppressed: number
  peopleFlagged: number
  nonBounce: number
  errors: number
  items: Array<{
    messageKey: string
    recipientEmails: string[]
    bounceType: EmailBounceType
    shouldSuppress: boolean
    smtpCode: string | null
    reason: string
  }>
}

/** Poll the Failed Message mailbox and record any new bounce notices. */
export async function syncEmailBounces(
  event: H3Event,
  options: EmailBounceSyncOptions = {},
): Promise<EmailBounceSyncSummary> {
  const config = bounceImapConfigFromEnv()
  const summary: EmailBounceSyncSummary = {
    configured: Boolean(config),
    messages: 0,
    bounces: 0,
    hard: 0,
    mailboxFull: 0,
    duplicates: 0,
    suppressed: 0,
    peopleFlagged: 0,
    nonBounce: 0,
    errors: 0,
    items: [],
  }
  if (!config) return summary
  const messages = await fetchImapBounceMessages({
    ...config,
    limit: Math.max(1, Math.min(500, options.limit ?? config.limit)),
  })
  summary.messages = messages.length
  for (const raw of messages) {
    try {
      const parsed = parseRawEmail(raw)
      const classification = classifyEmailBounce({
        subject: parsed.subject,
        from: parsed.from,
        textParts: parsed.textParts,
        body: parsed.text,
      })
      if (!classification.isBounce) {
        summary.nonBounce += 1
        continue
      }
      summary.bounces += 1
      if (classification.bounceType === 'hard') summary.hard += 1
      else if (classification.bounceType === 'mailbox_full') summary.mailboxFull += 1
      const messageKey = parsed.messageId
        ? `id:${parsed.messageId}`
        : `sha256:${sha256Hex(raw)}`
      const item = {
        messageKey,
        recipientEmails: classification.recipientEmails,
        bounceType: classification.bounceType,
        shouldSuppress: classification.shouldSuppress,
        smtpCode: classification.smtpCode,
        reason: classification.reason,
      }
      if (options.dry) {
        summary.items.push(item)
        continue
      }
      const result = await recordEmailBounce(event, item)
      if (result.duplicate) summary.duplicates += 1
      summary.peopleFlagged += result.matchedPeople
      if (result.suppressionCreated) summary.suppressed += 1
      if (result.matchedPeople > 0 || result.suppressionCreated) summary.items.push(item)
    } catch {
      summary.errors += 1
    }
  }
  return summary
}
