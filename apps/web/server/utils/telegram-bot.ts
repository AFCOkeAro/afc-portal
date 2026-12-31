import {
  createHash,
  createHmac,
  createPublicKey,
  randomInt,
  timingSafeEqual,
  verify as verifySignature,
} from 'node:crypto'
import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import { sendTelegramLinkCodeEmail } from './member-mail'
import {
  buildPastorReport,
  renderPastorReport,
  type PastorReportKind,
} from './pastor-report'
import {
  loadTelegramRecipients,
  type TelegramReportRecipient,
} from './telegram-recipients'
import { splitForTelegram, telegramConfigFromRuntime } from './telegram'
import { notifySuperAdminsTelegramLink } from './telegram-linked'
import { formatFriendlyDate, formatFriendlyDateTime } from '@afc/shared'

export interface TelegramBotChat {
  id: string
  type?: string
  title?: string
  username?: string
  first_name?: string
  last_name?: string
}

export interface TelegramBotUpdate {
  update_id?: number
  message?: {
    chat?: TelegramBotChat
    from?: TelegramBotChat
    text?: string
  }
  callback_query?: {
    id?: string
    from?: TelegramBotChat
    data?: string
    message?: {
      chat?: TelegramBotChat
      message_id?: number
    }
  }
}

export interface TelegramBotReply {
  ok: boolean
  error?: string
}

export async function telegramBotServerToken(event: H3Event): Promise<string> {
  const server = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (server) return server
  return directusAdminToken(event).catch(() => '')
}

export function telegramSiteUrl(event: H3Event): string {
  const config = useRuntimeConfig(event)
  return String(
    config.public?.siteUrl ?? config.siteUrl ?? process.env.NUXT_PUBLIC_SITE_URL ?? '',
  )
    .trim()
    .replace(/\/+$/, '')
}

export function telegramWebhookSecret(token: string, sessionSecret: string): string {
  return createHash('sha256').update(`${token}:${sessionSecret}`).digest('hex')
}

export async function telegramBotApi(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  if (!token) return { ok: false, description: 'Telegram bot token is not configured' }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const parsed = (await res.json().catch(() => null)) as {
      ok?: boolean
      result?: unknown
      description?: string
    } | null
    return {
      ok: Boolean(parsed?.ok && res.ok),
      result: parsed?.result,
      description: parsed?.description,
    }
  } catch (cause) {
    return {
      ok: false,
      description: cause instanceof Error ? cause.message : String(cause),
    }
  }
}

export async function sendTelegramPhoto(
  token: string,
  chatId: string,
  png: Buffer,
  filename: string,
  caption = '',
): Promise<TelegramBotReply> {
  if (!token) return { ok: false, error: 'Telegram bot token is not configured' }
  try {
    const form = new FormData()
    form.append('chat_id', chatId)
    if (caption) form.append('caption', caption)
    form.append('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), filename)
    const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      body: form,
    })
    const parsed = (await res.json().catch(() => null)) as {
      ok?: boolean
      result?: unknown
      description?: string
    } | null
    return {
      ok: Boolean(parsed?.ok && res.ok),
      ...(parsed?.ok && res.ok
        ? {}
        : { error: parsed?.description ?? 'Telegram rejected the photo' }),
    }
  } catch (cause) {
    return {
      ok: false,
      error: cause instanceof Error ? cause.message : String(cause),
    }
  }
}

export async function sendTelegramChatMessage(
  token: string,
  chatId: string,
  text: string,
  extra: Record<string, unknown> = {},
): Promise<TelegramBotReply> {
  const chunks = splitForTelegram(text)
  try {
    for (let index = 0; index < chunks.length; index += 1) {
      const isLast = index === chunks.length - 1
      const result = await telegramBotApi(token, 'sendMessage', {
        chat_id: chatId,
        text: chunks[index],
        ...(isLast ? extra : {}),
      })
      if (!result.ok) {
        return { ok: false, error: result.description ?? 'Telegram rejected the message' }
      }
    }
    return { ok: true }
  } catch (cause) {
    return {
      ok: false,
      error: cause instanceof Error ? cause.message : String(cause),
    }
  }
}

function telegramRawCheckString(initData: string, dropSignature: boolean): string {
  const pairs: Array<[string, string]> = []
  for (const part of initData.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const rawKey = eq === -1 ? part : part.slice(0, eq)
    const rawValue = eq === -1 ? '' : part.slice(eq + 1)
    let key = rawKey
    try {
      key = decodeURIComponent(rawKey)
    } catch {
      // keep raw key
    }
    if (key === 'hash') continue
    if (dropSignature && key === 'signature') continue
    pairs.push([key, rawValue])
  }
  return pairs
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')
}

function telegramSignatureValid(
  token: string,
  checkString: string,
  signature: string,
): boolean {
  const botId = token.split(':')[0] ?? ''
  if (!botId || !signature) return false
  const message = Buffer.from(`${botId}:WebAppData\n${checkString}`)
  let sig: Buffer
  try {
    sig = Buffer.from(signature.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  } catch {
    return false
  }
  const publicKeys = [
    'e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d',
    '40055058a4ee38156a06562e52eece92a771bcd8346a8c4615cb7376eddf72ec',
  ]
  const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex')
  for (const hex of publicKeys) {
    try {
      const key = createPublicKey({
        key: Buffer.concat([spkiPrefix, Buffer.from(hex, 'hex')]),
        format: 'der',
        type: 'spki',
      })
      if (verifySignature(null, message, key, sig)) return true
    } catch {
      // Try next key.
    }
  }
  return false
}

export function verifyTelegramInitData(
  token: string,
  rawInitData: string,
): {
  ok: boolean
  user?: { id: string; first_name?: string; last_name?: string; username?: string }
  error?: string
} {
  if (!token || !rawInitData) return { ok: false, error: 'Missing Telegram init data' }
  let initData = rawInitData.trim()
  if (initData.startsWith('?') || initData.startsWith('#')) initData = initData.slice(1)
  for (
    let pass = 0;
    pass < 3 &&
    !initData.includes('hash=') &&
    !initData.includes('signature=') &&
    /%3D|%26/i.test(initData);
    pass += 1
  ) {
    try {
      const decoded = decodeURIComponent(initData)
      if (decoded === initData) break
      initData = decoded
    } catch {
      break
    }
  }
  const params = new URLSearchParams(initData)
  const hash = (params.get('hash') ?? '').trim().toLowerCase()
  const signature = (params.get('signature') ?? '').trim()
  const entries = [...params.entries()].filter(([key]) => key !== 'hash')
  const sortEntries = (list: Array<[string, string]>) =>
    [...list]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, value]) => `${key}=${value}`)
      .join('\n')
  // Telegram's documented WebAppData derivation constant, not a secret.
  const secretKey = createHmac('sha256', 'WebAppData').update(token).digest() // skylos: ignore[SKY-S101] Telegram WebAppData algorithm constant, not a credential
  const expectedFor = (checkString: string) =>
    createHmac('sha256', secretKey).update(checkString).digest('hex')
  const matches = (expected: string) => {
    if (!/^[0-9a-f]{64}$/.test(hash)) return false
    const a = Buffer.from(hash, 'hex')
    const b = Buffer.from(expected, 'hex')
    return a.length === b.length && timingSafeEqual(a, b)
  }
  let valid = false
  if (/^[0-9a-f]{64}$/.test(hash)) {
    valid =
      matches(expectedFor(sortEntries(entries))) ||
      matches(expectedFor(sortEntries(entries.filter(([key]) => key !== 'signature')))) ||
      matches(expectedFor(telegramRawCheckString(initData, false))) ||
      matches(expectedFor(telegramRawCheckString(initData, true)))
  }
  if (!valid && signature) {
    valid =
      telegramSignatureValid(
        token,
        sortEntries(entries.filter(([key]) => key !== 'signature')),
        signature,
      ) || telegramSignatureValid(token, sortEntries(entries), signature)
  }
  if (!valid) {
    return {
      ok: false,
      error: signature
        ? 'Invalid Telegram signature'
        : hash
          ? 'Invalid Telegram hash'
          : 'Missing Telegram hash or signature',
    }
  }
  const authDate = Number(params.get('auth_date') ?? 0)
  if (Number.isFinite(authDate) && authDate > 0) {
    const ageMs = Date.now() - authDate * 1000
    if (ageMs > 7 * 24 * 60 * 60 * 1000) {
      return { ok: false, error: 'Telegram session expired' }
    }
  }
  try {
    const user = JSON.parse(params.get('user') ?? '{}') as {
      id?: number | string
      first_name?: string
      last_name?: string
      username?: string
    }
    if (user.id === undefined || user.id === null) {
      return { ok: false, error: 'Telegram user missing' }
    }
    return {
      ok: true,
      user: {
        id: String(user.id),
        first_name: user.first_name,
        last_name: user.last_name,
        username: user.username,
      },
    }
  } catch {
    return { ok: false, error: 'Invalid Telegram user payload' }
  }
}

/** Best-effort chat register write (used by the webhook for chat discovery). */
export async function upsertTelegramBotChat(
  event: H3Event,
  chat: TelegramBotChat,
  command: string,
): Promise<void> {
  const chatId = chat.id ? String(chat.id) : ''
  if (!chatId) return
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return
    const label =
      chat.title ||
      [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim() ||
      chat.username ||
      'Telegram chat'
    const now = new Date().toISOString()
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/telegram_bot_chats',
      {
        accessToken: token,
        query: {
          filter: { chat_id: { _eq: chatId } },
          fields: 'id',
          limit: 1,
        },
      },
    )
    const row = existing.data?.[0]
    if (row) {
      await directusFetch(event, `/items/telegram_bot_chats/${row.id}`, {
        method: 'PATCH',
        accessToken: token,
        body: {
          label,
          username: chat.username ?? null,
          last_command: command.slice(0, 80),
          updated_at: now,
        },
      })
    } else {
      await directusFetch(event, '/items/telegram_bot_chats', {
        method: 'POST',
        accessToken: token,
        body: {
          chat_id: chatId,
          label,
          username: chat.username ?? null,
          last_command: command.slice(0, 80),
          created_at: now,
          updated_at: now,
        },
      })
    }
  } catch {
    // Chat discovery is best-effort; bot replies still work.
  }
}

export async function resolveTelegramBotRecipient(
  event: H3Event,
  token: string,
  chatId: string,
): Promise<TelegramReportRecipient | null> {
  try {
    const recipients = await loadTelegramRecipients(event, token, {
      token: '',
      pastorChatIds: [],
      chatId: '',
    })
    return recipients.find((row) => row.chatId === chatId) ?? null
  } catch {
    return null
  }
}

interface ChatLinkRow {
  id: string
  link_step: string | null
  link_email: string | null
  link_person_id: string | null
  link_user_id: string | null
  link_code_hash: string | null
  link_expires_at: string | null
}

async function getChatLinkRow(
  event: H3Event,
  token: string,
  chatId: string,
): Promise<ChatLinkRow | null> {
  try {
    const res = await directusFetch<{ data: ChatLinkRow[] }>(
      event,
      '/items/telegram_bot_chats',
      {
        accessToken: token,
        query: {
          filter: { chat_id: { _eq: chatId } },
          fields:
            'id,link_step,link_email,link_person_id,link_user_id,link_code_hash,link_expires_at',
          limit: 1,
        },
      },
    )
    return res.data?.[0] ?? null
  } catch {
    return null
  }
}

async function setChatLinkState(
  event: H3Event,
  token: string,
  chatId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  try {
    const row = await getChatLinkRow(event, token, chatId)
    const now = new Date().toISOString()
    if (row) {
      await directusFetch(event, `/items/telegram_bot_chats/${row.id}`, {
        method: 'PATCH',
        accessToken: token,
        body: { ...fields, updated_at: now },
      })
    } else {
      await directusFetch(event, '/items/telegram_bot_chats', {
        method: 'POST',
        accessToken: token,
        body: { chat_id: chatId, ...fields, created_at: now, updated_at: now },
      })
    }
  } catch {
    // Linking state is best-effort; the chat still receives a reply.
  }
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase()
}

interface TelegramLinkTarget {
  kind: 'person' | 'user'
  id: string
  first_name?: string | null
  last_name?: string | null
  email?: string | null
}

async function findTelegramLinkTarget(
  event: H3Event,
  token: string,
  email: string,
): Promise<TelegramLinkTarget | null> {
  const normalized = normalizeEmail(email)
  try {
    const people = await directusFetch<{
      data: Array<{
        id: string
        first_name?: string | null
        last_name?: string | null
        email?: string | null
        status?: string | null
      }>
    }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: { email: { _icontains: normalized } },
        fields: 'id,first_name,last_name,email,status',
        limit: 20,
      },
    })
    const match = (people.data ?? []).find(
      (row) =>
        normalizeEmail(String(row.email ?? '')) === normalized &&
        String(row.status ?? 'active') !== 'archived',
    )
    if (match) {
      return {
        kind: 'person',
        id: String(match.id),
        first_name: match.first_name,
        last_name: match.last_name,
        email: match.email,
      }
    }
  } catch {
    // Try Directus staff login email next.
  }
  try {
    const users = await directusFetch<{
      data: Array<{
        id: string
        email?: string | null
        first_name?: string | null
        last_name?: string | null
        person?: string | null
        member_person?: string | null
        status?: string | null
      }>
    }>(event, '/users', {
      accessToken: token,
      query: {
        filter: { email: { _icontains: normalized } },
        fields: 'id,email,first_name,last_name,person,member_person,status',
        limit: 20,
      },
    })
    const user = (users.data ?? []).find(
      (row) =>
        normalizeEmail(String(row.email ?? '')) === normalized &&
        (!row.status || ['active', 'published'].includes(String(row.status))),
    )
    if (!user) return null
    const personId = user.person ?? user.member_person
    if (personId) {
      const person = await directusFetch<{
        data: {
          id: string
          first_name?: string | null
          last_name?: string | null
          email?: string | null
          status?: string | null
        } | null
      }>(event, `/items/people/${personId}`, {
        accessToken: token,
        query: { fields: 'id,first_name,last_name,email,status' },
      })
      if (person.data && String(person.data.status ?? 'active') !== 'archived') {
        return {
          kind: 'person',
          id: String(person.data.id),
          first_name: person.data.first_name,
          last_name: person.data.last_name,
          email: person.data.email,
        }
      }
    }
    return {
      kind: 'user',
      id: String(user.id),
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
    }
  } catch {
    return null
  }
}
function linkCodeHash(code: string, pepper: string): string {
  return createHash('sha256').update(`${pepper}:${code}`).digest('hex')
}

/**
 * An email-code Telegram link proves the same address ownership as a welcome
 * confirmation: sync matching Directus login users linked to the person so
 * they count as email verified and skip another login code for that address.
 */
async function stampMatchingTelegramUsersEmailVerified(
  event: H3Event,
  serverToken: string,
  personId: string,
  email: string,
  verifiedAt: string,
): Promise<void> {
  try {
    const users = await directusFetch<{
      data: Array<{ id: string; email?: string | null }>
    }>(event, '/users', {
      accessToken: serverToken,
      query: {
        filter: {
          _or: [{ person: { _eq: personId } }, { member_person: { _eq: personId } }],
        },
        fields: 'id,email',
        limit: 10,
      },
    })
    for (const row of users.data ?? []) {
      if (normalizeEmail(String(row.email ?? '')) !== normalizeEmail(email)) continue
      await directusFetch(event, `/users/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        accessToken: serverToken,
        body: { email_verified_at: verifiedAt },
      }).catch(() => null)
    }
  } catch {
    // The person record verification still stands if user sync fails.
  }
}

function copyChatIdKeyboard(chatId: string) {
  return {
    inline_keyboard: [[{ text: 'Copy chat ID', copy_text: { text: chatId } }]],
  }
}

function chatActionKeyboard(chatId: string, linked: boolean) {
  const rows: Array<Array<Record<string, unknown>>> = [
    [{ text: 'Copy chat ID', copy_text: { text: chatId } }],
  ]
  if (!linked) rows.push([{ text: '🔗 Link my chat', callback_data: 'link' }])
  return { inline_keyboard: rows }
}

async function sendChatIdReply(
  token: string,
  chatId: string,
  text: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const result = await sendTelegramChatMessage(token, chatId, text, {
    parse_mode: 'Markdown',
    reply_markup: copyChatIdKeyboard(chatId),
    ...extra,
  })
  if (!result.ok) {
    await sendTelegramChatMessage(token, chatId, text, { parse_mode: 'Markdown' })
  }
}

function chatIdText(chatId: string, linked: boolean): string {
  return [
    linked
      ? '✅ This chat is linked to a person profile.'
      : 'ℹ️ This chat is not linked to a person profile yet.',
    '',
    'Your Telegram chat ID:',
    `\`${chatId}\``,
    '',
    'Tap the above number to copy it and paste it in your profile, or send it to the Area Admin Officer with your name and branch.',
  ].join('\n')
}

/** Commands shown in Telegram's bot menu (setMyCommands). */
export const TELEGRAM_BOT_COMMANDS = [
  { command: 'start', description: 'Start the bot and get my chat ID' },
  { command: 'app', description: 'Open the portal mini app' },
  { command: 'report', description: "Today's scoped report" },
  { command: 'weekly', description: 'Weekly (next 7 days) report' },
  { command: 'events', description: 'Upcoming events in my scope' },
  { command: 'attendance', description: 'Recent attendance summary' },
  { command: 'tasks', description: 'My open tasks' },
  { command: 'link', description: 'Link this chat to my church record' },
  { command: 'unlink', description: 'Remove this chat from my record' },
  { command: 'id', description: 'Show my Telegram chat ID' },
  { command: 'help', description: 'List bot commands' },
] as const

export function telegramBotHelpText(chatId: string, siteUrl: string): string {
  return [
    '⛪ Apostolic Faith Church Portal bot',
    '',
    `Your chat ID: \`${chatId}\``,
    '',
    'Commands:',
    '/id — show your Telegram chat ID to copy into your profile',
    '/report — send today’s scoped pastor report',
    '/weekly — send the weekly (next 7 days) report',
    '/events — upcoming events in your scope',
    '/attendance — recent attendance summary for your scope',
    '/tasks — open tasks assigned to you',
    '/link — link this Telegram chat to your church record by email code',
    '/unlink — remove this Telegram chat from your record',
    '/app — open the portal mini app',
    '/help — show this list',
    '',
    'Link this chat on your person profile first so the bot knows your branch,',
    'zone or area scope.',
    ...(siteUrl ? [`Portal: ${siteUrl}`] : []),
  ].join('\n')
}

function fmtBotDateTime(iso: string): string {
  return formatFriendlyDateTime(iso) || iso
}

function fmtBotDate(iso: string): string {
  return formatFriendlyDate(iso) || iso
}

/** Attendance summary shared by the bot and the mini app. */
export async function loadBotAttendance(
  event: H3Event,
  token: string,
  branchIds: string[] | null,
  youthOnly = false,
): Promise<{
  recent: Array<{
    id: string
    date: string
    title: string
    headcount: number
    sessionType: string
    preacherName: string
    sermonTopic: string
    lessonNumber: string
    lessonTitle: string
  }>
  last7Total: number
  last7Sessions: number
  average28: number | null
  sessions28: number
}> {
  const now = new Date()
  const since = new Date(now.getTime() - 27 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
  const weekAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
  if (branchIds && branchIds.length === 0) {
    return {
      recent: [],
      last7Total: 0,
      last7Sessions: 0,
      average28: null,
      sessions28: 0,
    }
  }
  try {
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/attendance_sessions',
      {
        accessToken: token,
        query: {
          filter: {
            _and: [
              { session_date: { _gte: since } },
              { held: { _eq: true } },
              ...(branchIds ? [{ branch: { _in: branchIds } }] : []),
              ...(youthOnly ? [{ session_type: { _eq: 'youth_service' } }] : []),
            ],
          },
          fields:
            'id,branch,session_date,session_name,session_type,headcount_total,preacher_name,sermon_topic,lesson_number,lesson_title',
          sort: '-session_date',
          limit: 200,
        },
      },
    )
    const rows = (res.data ?? []).map((row) => ({
      id: String(row.id),
      date: String(row.session_date ?? '').slice(0, 10),
      title: String(row.session_name ?? row.session_type ?? 'Service'),
      headcount: Number(row.headcount_total ?? 0),
      sessionType: String(row.session_type ?? ''),
      preacherName: String(row.preacher_name ?? ''),
      sermonTopic: String(row.sermon_topic ?? ''),
      lessonNumber: String(row.lesson_number ?? ''),
      lessonTitle: String(row.lesson_title ?? ''),
    }))
    const week = rows.filter((row) => row.date >= weekAgo)
    const total28 = rows.reduce((sum, row) => sum + row.headcount, 0)
    return {
      recent: rows.slice(0, 8),
      last7Total: week.reduce((sum, row) => sum + row.headcount, 0),
      last7Sessions: week.length,
      average28: rows.length > 0 ? Math.round((total28 / rows.length) * 10) / 10 : null,
      sessions28: rows.length,
    }
  } catch {
    return {
      recent: [],
      last7Total: 0,
      last7Sessions: 0,
      average28: null,
      sessions28: 0,
    }
  }
}

export async function loadBotUpcomingEvents(
  event: H3Event,
  token: string,
  branchIds: string[] | null,
  days = 30,
  limit = 8,
  youthOnly = false,
): Promise<
  Array<{
    id: string
    title: string
    startAt: string
    location: string | null
    branchName: string | null
  }>
> {
  if (branchIds && branchIds.length === 0) return []
  const nowIso = new Date().toISOString()
  const endIso = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
  try {
    const [eventsRes, branchesRes] = await Promise.all([
      directusFetch<{ data: Array<Record<string, unknown>> }>(event, '/items/events', {
        accessToken: token,
        query: {
          filter: {
            _and: [
              { status: { _eq: 'published' } },
              { start_at: { _gte: nowIso, _lte: endIso } },
              ...(youthOnly
                ? [
                    {
                      _or: [
                        { audience: { _eq: 'youth' } },
                        { event_type: { _eq: 'youth' } },
                      ],
                    },
                  ]
                : []),
              ...(branchIds
                ? [
                    {
                      _or: [{ branch: { _in: branchIds } }, { branch: { _null: true } }],
                    },
                  ]
                : []),
            ],
          },
          fields: 'id,title,start_at,location,address,branch',
          sort: 'start_at',
          limit,
        },
      }),
      directusFetch<{ data: Array<{ id: string; name: string }> }>(
        event,
        '/items/branches',
        { accessToken: token, query: { fields: 'id,name', limit: -1 } },
      ).catch(() => ({ data: [] as Array<{ id: string; name: string }> })),
    ])
    const names = new Map(
      (branchesRes.data ?? []).map((row) => [String(row.id), String(row.name ?? '')]),
    )
    return (eventsRes.data ?? []).map((row) => {
      const branchId = row.branch ? String(row.branch) : null
      return {
        id: String(row.id),
        title: String(row.title ?? 'Untitled event'),
        startAt: String(row.start_at ?? ''),
        location:
          (row.location as string | null) ?? (row.address as string | null) ?? null,
        branchName: branchId ? (names.get(branchId) ?? null) : 'All branches',
      }
    })
  } catch {
    return []
  }
}

async function attendanceText(
  event: H3Event,
  token: string,
  recipient: TelegramReportRecipient,
): Promise<string> {
  const data = await loadBotAttendance(
    event,
    token,
    recipient.branchIds,
    recipient.youthOnly,
  )
  const lines = [
    '📊 Attendance summary',
    `📍 ${recipient.scopeLabel}`,
    '',
    `Last 7 days: ${data.last7Total} across ${data.last7Sessions} session${data.last7Sessions === 1 ? '' : 's'}`,
    `4-week average: ${
      data.average28 === null
        ? 'unavailable'
        : `${data.average28} over ${data.sessions28} session${data.sessions28 === 1 ? '' : 's'}`
    }`,
  ]
  if (data.recent.length > 0) {
    lines.push('', 'Recent sessions:')
    for (const row of data.recent.slice(0, 6)) {
      const details: string[] = []
      if (row.preacherName || row.sermonTopic) {
        details.push(
          `Preacher: ${row.preacherName || '—'} · Topic: ${row.sermonTopic || '—'}`,
        )
      }
      if (row.lessonNumber || row.lessonTitle) {
        details.push(
          `${row.lessonNumber ? `Lesson ${row.lessonNumber}` : 'Lesson'}${row.lessonTitle ? ` — ${row.lessonTitle}` : ''}`,
        )
      }
      lines.push(
        `• ${fmtBotDate(row.date)} — ${row.title}: ${row.headcount}${details.length > 0 ? ` · ${details.join(' · ')}` : ''}`,
      )
    }
  }
  return lines.join('\n')
}

async function eventsText(
  event: H3Event,
  token: string,
  recipient: TelegramReportRecipient,
): Promise<string> {
  const events = await loadBotUpcomingEvents(
    event,
    token,
    recipient.branchIds,
    30,
    10,
    recipient.youthOnly,
  )
  const lines = ['📅 Upcoming events (next 30 days)', `📍 ${recipient.scopeLabel}`, '']
  if (events.length === 0) {
    lines.push('No published events scheduled in your scope.')
  } else {
    for (const row of events) {
      const meta = [row.location, row.branchName].filter(Boolean).join(' · ')
      lines.push(
        `• ${fmtBotDateTime(row.startAt)} — ${row.title}${meta ? ` (${meta})` : ''}`,
      )
    }
  }
  return lines.join('\n')
}

async function tasksText(
  event: H3Event,
  token: string,
  recipient: TelegramReportRecipient,
): Promise<string> {
  if (!recipient.personId) {
    return 'Your profile is not linked to a person record yet, so I cannot list tasks. Ask the church office to link your staff login person.'
  }
  try {
    const users = await directusFetch<{ data: Array<{ id: string }> }>(event, '/users', {
      accessToken: token,
      query: {
        filter: { person: { _eq: recipient.personId } },
        fields: 'id',
        limit: 20,
      },
    })
    const userIds = (users.data ?? []).map((row) => String(row.id))
    const or: Array<Record<string, unknown>> = [
      { assignee_person: { _eq: recipient.personId } },
    ]
    if (userIds.length > 0) or.push({ assignee_user: { _in: userIds } })
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/tasks',
      {
        accessToken: token,
        query: {
          filter: {
            _and: [{ status: { _nin: ['done', 'cancelled'] } }, { _or: or }],
          },
          fields: 'id,title,due_date,status,priority,branch',
          sort: 'due_date',
          limit: 10,
        },
      },
    )
    const rows = res.data ?? []
    const lines = ['📋 Open tasks assigned to you', '']
    if (rows.length === 0) lines.push('No open tasks assigned to you. 🎉')
    else {
      for (const row of rows) {
        lines.push(
          `• ${String(row.title ?? 'Task')} — due ${row.due_date ? fmtBotDate(String(row.due_date)) : 'no date'} · ${String(row.status ?? 'todo')} · ${String(row.priority ?? 'normal')}`,
        )
      }
    }
    return lines.join('\n')
  } catch {
    return 'Could not load tasks right now. Try again shortly.'
  }
}

const TELEGRAM_LINK_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

async function beginTelegramLinkEmail(
  event: H3Event,
  token: string,
  serverToken: string,
  chatId: string,
  emailInput: string,
): Promise<void> {
  const email = normalizeEmail(emailInput)
  const target = await findTelegramLinkTarget(event, serverToken, email)
  if (!target) {
    console.info(
      JSON.stringify({
        event: 'telegram_link',
        stage: 'email_submitted',
        target: 'none',
      }),
    )
    await sendTelegramChatMessage(
      token,
      chatId,
      'No active church record or staff login was found for that email. Check the spelling and try again, or ask the church office to update your email. Send /cancel to stop.',
    )
    return
  }
  const code = String(randomInt(100000, 1000000))
  const pepper = String(useRuntimeConfig(event).sessionSecret ?? '')
  const expires = new Date(Date.now() + 15 * 60 * 1000).toISOString()
  console.info(
    JSON.stringify({
      event: 'telegram_link',
      stage: 'email_submitted',
      target: target.kind,
    }),
  )
  try {
    await sendTelegramLinkCodeEmail(event, {
      to: email,
      firstName: String(target.first_name ?? ''),
      code,
    })
    console.info(
      JSON.stringify({
        event: 'telegram_link',
        stage: 'code_email',
        outcome: 'sent',
      }),
    )
  } catch {
    console.info(
      JSON.stringify({
        event: 'telegram_link',
        stage: 'code_email',
        outcome: 'failed',
      }),
    )
    await sendTelegramChatMessage(
      token,
      chatId,
      'We could not send the verification email right now. Try again shortly or ask the church office.',
    )
    return
  }
  await setChatLinkState(event, serverToken, chatId, {
    link_step: 'awaiting_code',
    link_email: email,
    link_person_id: target.kind === 'person' ? target.id : null,
    link_user_id: target.kind === 'user' ? target.id : null,
    link_code_hash: linkCodeHash(code, pepper),
    link_expires_at: expires,
  })
  await sendTelegramChatMessage(
    token,
    chatId,
    '📧 We sent a 6-digit code to that email. Reply with the code to finish linking. It expires in 15 minutes. Send /cancel to stop.',
  )
}

export async function handleTelegramMessage(
  event: H3Event,
  token: string,
  chatId: string,
  text: string,
): Promise<void> {
  const siteUrl = telegramSiteUrl(event)
  const trimmed = text.trim()
  const first = trimmed.split(/\s+/)[0] ?? ''
  const command = first.startsWith('/') ? first.slice(1).split('@')[0]!.toLowerCase() : ''
  const serverToken = await telegramBotServerToken(event)
  const recipient = serverToken
    ? await resolveTelegramBotRecipient(event, serverToken, chatId)
    : null
  const linked = Boolean(recipient)
  const chatState =
    serverToken && chatId ? await getChatLinkRow(event, serverToken, chatId) : null
  const awaitingEmail = !command && chatState?.link_step === 'awaiting_email'
  const awaitingCode = !command && chatState?.link_step === 'awaiting_code'

  if (command === 'cancel') {
    if (serverToken) {
      await setChatLinkState(event, serverToken, chatId, {
        link_step: null,
        link_email: null,
        link_person_id: null,
        link_user_id: null,
        link_code_hash: null,
        link_expires_at: null,
      })
    }
    await sendTelegramChatMessage(token, chatId, 'Cancelled. Send /help for commands.')
    return
  }

  if (command === 'link') {
    const linkArg = trimmed.slice(first.length).trim()
    if (linkArg !== '') {
      if (!TELEGRAM_LINK_EMAIL_RE.test(linkArg)) {
        await sendTelegramChatMessage(
          token,
          chatId,
          'That does not look like an email address. Send /link you@example.com with the email on your church record, or send /cancel.',
        )
        return
      }
      if (serverToken) {
        await beginTelegramLinkEmail(event, token, serverToken, chatId, linkArg)
      }
      return
    }
    if (serverToken) {
      await setChatLinkState(event, serverToken, chatId, {
        link_step: 'awaiting_email',
        link_email: null,
        link_person_id: null,
        link_user_id: null,
        link_code_hash: null,
        link_expires_at: null,
      })
    }
    await sendTelegramChatMessage(
      token,
      chatId,
      '🔗 Link this Telegram chat to your church account.\n\nSend your email address as the next message — use the email on your church person record or your staff login email. We will send a 6-digit code to that email. You can also send /link you@example.com in one message. Send /cancel to stop.',
      {
        reply_markup: {
          force_reply: true,
          selective: true,
          input_field_placeholder: 'Your email address',
        },
      },
    )
    return
  }

  if (command === 'unlink') {
    let unlinked = false
    const clearTarget = async (path: string) => {
      try {
        await directusFetch(event, path, {
          method: 'PATCH',
          accessToken: serverToken,
          body: { telegram_chat_id: null },
        })
        return true
      } catch {
        return false
      }
    }
    if (serverToken && recipient?.personId) {
      unlinked = (await clearTarget(`/items/people/${recipient.personId}`)) || unlinked
    }
    if (serverToken && recipient?.userId) {
      unlinked = (await clearTarget(`/users/${recipient.userId}`)) || unlinked
    }
    if (serverToken) {
      await setChatLinkState(event, serverToken, chatId, {
        link_step: null,
        link_email: null,
        link_person_id: null,
        link_user_id: null,
        link_code_hash: null,
        link_expires_at: null,
      })
    }
    await sendTelegramChatMessage(
      token,
      chatId,
      unlinked
        ? '✅ This Telegram chat was removed from your church record.'
        : 'This Telegram chat was not linked to a church record.',
    )
    return
  }

  if (awaitingEmail && serverToken) {
    const email = text.trim()
    if (!TELEGRAM_LINK_EMAIL_RE.test(email)) {
      await sendTelegramChatMessage(
        token,
        chatId,
        'That does not look like an email address. Reply with the email on your church record, or send /cancel.',
      )
      return
    }
    await beginTelegramLinkEmail(event, token, serverToken, chatId, email)
    return
  }

  if (awaitingCode && serverToken && chatState) {
    const code = text.trim()
    const pepper = String(useRuntimeConfig(event).sessionSecret ?? '')
    const expected = String(chatState.link_code_hash ?? '')
    const expiresAt = chatState.link_expires_at
      ? Date.parse(chatState.link_expires_at)
      : 0
    const valid =
      /^\d{6}$/.test(code) &&
      expiresAt > Date.now() &&
      expected.length > 0 &&
      (() => {
        const actual = linkCodeHash(code, pepper)
        const a = Buffer.from(actual, 'hex')
        const b = Buffer.from(expected, 'hex')
        return a.length === b.length && timingSafeEqual(a, b)
      })()
    if (!valid) {
      await sendTelegramChatMessage(
        token,
        chatId,
        'That code is not correct or has expired. Try again, or send /link to restart.',
      )
      return
    }
    if (!chatState.link_person_id && !chatState.link_user_id) {
      await sendTelegramChatMessage(
        token,
        chatId,
        'This linking request expired. Send /link to restart.',
      )
      return
    }
    const verifiedAt = new Date().toISOString()
    const linkEmail = normalizeEmail(String(chatState.link_email ?? ''))
    let emailVerified: boolean
    try {
      if (chatState.link_person_id) {
        const personId = String(chatState.link_person_id)
        const person = await directusFetch<{
          data: { email?: string | null } | null
        }>(event, `/items/people/${encodeURIComponent(personId)}`, {
          accessToken: serverToken,
          query: { fields: 'email' },
        }).catch(() => ({ data: null }))
        emailVerified =
          linkEmail !== '' &&
          normalizeEmail(String(person.data?.email ?? '')) === linkEmail
        await directusFetch(event, `/items/people/${encodeURIComponent(personId)}`, {
          method: 'PATCH',
          accessToken: serverToken,
          body: {
            telegram_chat_id: chatId,
            ...(emailVerified ? { email_verified_at: verifiedAt } : {}),
          },
        })
        if (emailVerified) {
          await stampMatchingTelegramUsersEmailVerified(
            event,
            serverToken,
            personId,
            linkEmail,
            verifiedAt,
          )
        }
      } else {
        const userId = String(chatState.link_user_id)
        emailVerified = linkEmail !== ''
        await directusFetch(event, `/users/${encodeURIComponent(userId)}`, {
          method: 'PATCH',
          accessToken: serverToken,
          body: {
            telegram_chat_id: chatId,
            ...(emailVerified ? { email_verified_at: verifiedAt } : {}),
          },
        })
        if (emailVerified) {
          const user = await directusFetch<{
            data: {
              email?: string | null
              person?: string | null
              member_person?: string | null
            } | null
          }>(event, `/users/${encodeURIComponent(userId)}`, {
            accessToken: serverToken,
            query: { fields: 'email,person,member_person' },
          }).catch(() => ({ data: null }))
          const personId = user.data?.person ?? user.data?.member_person
          if (personId && normalizeEmail(String(user.data?.email ?? '')) === linkEmail) {
            const person = await directusFetch<{
              data: { email?: string | null } | null
            }>(event, `/items/people/${encodeURIComponent(personId)}`, {
              accessToken: serverToken,
              query: { fields: 'email' },
            }).catch(() => ({ data: null }))
            if (normalizeEmail(String(person.data?.email ?? '')) === linkEmail) {
              await directusFetch(
                event,
                `/items/people/${encodeURIComponent(personId)}`,
                {
                  method: 'PATCH',
                  accessToken: serverToken,
                  body: { email_verified_at: verifiedAt },
                },
              ).catch(() => null)
            }
          }
        }
      }
    } catch {
      await sendTelegramChatMessage(
        token,
        chatId,
        'Could not save the link right now. Try again shortly.',
      )
      return
    }
    await setChatLinkState(event, serverToken, chatId, {
      link_step: null,
      link_email: null,
      link_person_id: null,
      link_user_id: null,
      link_code_hash: null,
      link_expires_at: null,
    })
    await notifySuperAdminsTelegramLink(event, {
      chatId,
      source: chatState.link_user_id ? 'user' : 'person',
      personId: chatState.link_person_id ?? null,
      userId: chatState.link_user_id ?? null,
    }).catch(() => 0)
    const linkedRecipient = await resolveTelegramBotRecipient(event, serverToken, chatId)
    await sendTelegramChatMessage(
      token,
      chatId,
      [
        '✅ Success! This Telegram chat is now linked to your church account.',
        ...(emailVerified ? ['Email verified ✓'] : []),
        ...(linkedRecipient?.name ? [`Account: ${linkedRecipient.name}`] : []),
        ...(linkedRecipient?.scopeLabel ? [`Scope: ${linkedRecipient.scopeLabel}`] : []),
        '',
        'You will now receive your scoped reports and alerts here. Send /help for commands.',
      ].join('\n'),
    )
    return
  }

  if (command && chatState?.link_step && serverToken) {
    await setChatLinkState(event, serverToken, chatId, {
      link_step: null,
      link_email: null,
      link_person_id: null,
      link_user_id: null,
      link_code_hash: null,
      link_expires_at: null,
    })
  }

  if (command === 'start' || command === 'id' || command === 'chatid') {
    await sendChatIdReply(
      token,
      chatId,
      [
        ...(command === 'start'
          ? ['👋 Welcome to the Apostolic Faith Church Portal bot.', '']
          : []),
        chatIdText(chatId, linked),
        '',
        linked
          ? 'Send /help to see all commands.'
          : 'Tap “Link my chat” below to link this chat now, or send /help to see all commands.',
      ].join('\n'),
      { reply_markup: chatActionKeyboard(chatId, linked) },
    )
    return
  }
  if (command === 'help' || command === '') {
    await sendChatIdReply(token, chatId, telegramBotHelpText(chatId, siteUrl), {
      reply_markup: chatActionKeyboard(chatId, linked),
    })
    return
  }
  if (command === 'app') {
    const appUrl = siteUrl ? `${siteUrl}/telegram/app` : ''
    if (!appUrl) {
      await sendTelegramChatMessage(token, chatId, chatIdText(chatId, linked), {
        parse_mode: 'Markdown',
      })
      return
    }
    const result = await sendTelegramChatMessage(
      token,
      chatId,
      linked
        ? '📱 Open the portal mini app for weekly attendance, upcoming events and reports.'
        : chatIdText(chatId, linked),
      {
        ...(linked ? {} : { parse_mode: 'Markdown' }),
        reply_markup: {
          inline_keyboard: [
            ...(linked
              ? []
              : [
                  [{ text: 'Copy chat ID', copy_text: { text: chatId } }],
                  [{ text: '🔗 Link my chat', callback_data: 'link' }],
                ]),
            [{ text: 'Open portal mini app', web_app: { url: appUrl } }],
          ],
        },
      },
    )
    if (!result.ok) {
      await sendTelegramChatMessage(token, chatId, `Open the mini app: ${appUrl}`)
    }
    return
  }
  if (!recipient) {
    await sendChatIdReply(token, chatId, chatIdText(chatId, false), {
      reply_markup: chatActionKeyboard(chatId, false),
    })
    return
  }
  if (command === 'report' || command === 'weekly') {
    if (!recipient.reportEligible) {
      await sendTelegramChatMessage(
        token,
        chatId,
        'Telegram reports are disabled for this account (mode: staff). Ask the church office to set your Telegram report mode to youth-only or full.',
      )
      return
    }
    const kind: PastorReportKind = command === 'weekly' ? 'weekly' : 'daily'
    const report = await buildPastorReport(event, serverToken, kind, new Date(), {
      branchIds: recipient.branchIds,
      label: recipient.scopeLabel,
      youthOnly: recipient.youthOnly,
    }).catch(() => null)
    if (!report) {
      await sendTelegramChatMessage(
        token,
        chatId,
        'Could not build the report right now.',
      )
      return
    }
    await sendTelegramChatMessage(token, chatId, renderPastorReport(report), {
      parse_mode: 'HTML',
    })
    return
  }
  if (command === 'events') {
    await sendTelegramChatMessage(
      token,
      chatId,
      await eventsText(event, serverToken, recipient),
    )
    return
  }
  if (command === 'attendance') {
    await sendTelegramChatMessage(
      token,
      chatId,
      await attendanceText(event, serverToken, recipient),
    )
    return
  }
  if (command === 'tasks') {
    await sendTelegramChatMessage(
      token,
      chatId,
      await tasksText(event, serverToken, recipient),
    )
    return
  }
  await sendTelegramChatMessage(
    token,
    chatId,
    [`Unknown command: /${command}`, '', telegramBotHelpText(chatId, siteUrl)].join('\n'),
  )
}

export async function handleTelegramUpdate(
  event: H3Event,
  update: TelegramBotUpdate,
): Promise<void> {
  const callback = update.callback_query
  if (callback?.data) {
    const chat = callback.message?.chat
    if (!chat?.id) return
    const chatId = String(chat.id)
    await upsertTelegramBotChat(event, chat, `/callback:${callback.data}`)
    const config = useRuntimeConfig(event)
    const cfg = telegramConfigFromRuntime(config)
    if (!cfg.token) return
    if (callback.id) {
      await telegramBotApi(cfg.token, 'answerCallbackQuery', {
        callback_query_id: callback.id,
      })
    }
    if (callback.data === 'link') {
      await handleTelegramMessage(event, cfg.token, chatId, '/link')
    } else if (callback.data === 'unlink') {
      await handleTelegramMessage(event, cfg.token, chatId, '/unlink')
    }
    return
  }
  const message = update.message
  const chat = message?.chat
  if (!chat?.id) return
  const chatId = String(chat.id)
  const text = String(message?.text ?? '').trim()
  const first = text.split(/\s+/)[0] ?? ''
  await upsertTelegramBotChat(event, chat, first || '(message)')
  if (!text) return
  const config = useRuntimeConfig(event)
  const cfg = telegramConfigFromRuntime(config)
  if (!cfg.token) return
  await handleTelegramMessage(event, cfg.token, chatId, text)
}
