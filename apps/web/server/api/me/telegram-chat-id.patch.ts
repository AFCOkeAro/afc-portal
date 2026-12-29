import { directusFetch } from '../../utils/directus'
import { readSession } from '../../utils/session'
import { notifySuperAdminsTelegramLink } from '../../utils/telegram-linked'

async function resolveSessionTarget(
  event: import('h3').H3Event,
  token: string,
): Promise<{ kind: 'person' | 'user'; id: string }> {
  const session = await readSession(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Sign in to continue' })
  }
  if (session.session.user.personId) {
    return { kind: 'person', id: String(session.session.user.personId) }
  }
  try {
    const user = await directusFetch<{
      data: { person?: string | null; member_person?: string | null } | null
    }>(event, `/users/${session.session.user.id}`, {
      accessToken: token,
      query: { fields: 'person,member_person' },
    })
    const personId = user.data?.person ?? user.data?.member_person
    if (personId) return { kind: 'person', id: String(personId) }
  } catch {
    // Fall back to the staff login row itself.
  }
  return { kind: 'user', id: String(session.session.user.id) }
}

/** PATCH /api/me/telegram-chat-id — any signed-in person/staff updates their own chat id. */
export default defineEventHandler(async (event) => {
  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The profile store is not configured',
      data: { code: 'directus_not_configured' },
    })
  }
  const target = await resolveSessionTarget(event, token)
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const raw = body.telegram_chat_id
  const value =
    typeof raw === 'string'
      ? raw.trim()
      : raw === null || raw === undefined
        ? ''
        : String(raw).trim()
  if (value !== '' && !/^-?\d{6,20}$/.test(value)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter a valid Telegram chat id (digits, e.g. 123456789)',
      data: {
        code: 'validation_error',
        fields: { telegram_chat_id: 'Invalid Telegram chat id' },
      },
    })
  }
  const path =
    target.kind === 'person' ? `/items/people/${target.id}` : `/users/${target.id}`
  let previous: string
  try {
    const current = await directusFetch<{
      data: { telegram_chat_id?: string | null } | null
    }>(event, path, { accessToken: token, query: { fields: 'telegram_chat_id' } })
    previous = String(current.data?.telegram_chat_id ?? '').trim()
  } catch {
    previous = ''
  }
  await directusFetch(event, path, {
    method: 'PATCH',
    accessToken: token,
    body: { telegram_chat_id: value === '' ? null : value },
  })
  if (value !== '' && value !== previous) {
    await notifySuperAdminsTelegramLink(event, {
      chatId: value,
      source: target.kind,
      personId: target.kind === 'person' ? target.id : null,
      userId: target.kind === 'user' ? target.id : null,
    }).catch(() => 0)
  }
  return { data: { linked: true, telegram_chat_id: value === '' ? null : value } }
})
