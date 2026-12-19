import { directusFetch } from '../../utils/directus'
import { readSession } from '../../utils/session'

/** PATCH /api/me/telegram-chat-id — any signed-in person updates their own chat id. */
export default defineEventHandler(async (event) => {
  const session = await readSession(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Sign in to continue' })
  }
  let personId = session.session.user.personId
    ? String(session.session.user.personId)
    : ''
  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The profile store is not configured',
      data: { code: 'directus_not_configured' },
    })
  }
  if (!personId) {
    try {
      const user = await directusFetch<{
        data: { person?: string | null; member_person?: string | null } | null
      }>(event, `/users/${session.session.user.id}`, {
        accessToken: token,
        query: { fields: 'person,member_person' },
      })
      personId = String(user.data?.person ?? user.data?.member_person ?? '')
    } catch {
      personId = ''
    }
  }
  if (!personId) {
    throw createError({
      statusCode: 403,
      statusMessage:
        'This login is not linked to a person profile yet — contact the church office.',
      data: { code: 'no_person_link' },
    })
  }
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
  await directusFetch(event, `/items/people/${personId}`, {
    method: 'PATCH',
    accessToken: token,
    body: { telegram_chat_id: value === '' ? null : value },
  })
  return { data: { linked: true, telegram_chat_id: value === '' ? null : value } }
})
