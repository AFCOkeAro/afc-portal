import { directusFetch } from '../../utils/directus'
import { readSession } from '../../utils/session'

async function resolveSessionPersonId(
  event: import('h3').H3Event,
): Promise<string | null> {
  const session = await readSession(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Sign in to continue' })
  }
  if (session.session.user.personId) return String(session.session.user.personId)
  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token) return null
  try {
    const res = await directusFetch<{
      data: { person?: string | null; member_person?: string | null } | null
    }>(event, `/users/${session.session.user.id}`, {
      accessToken: token,
      query: { fields: 'person,member_person' },
    })
    return res.data?.person ?? res.data?.member_person ?? null
  } catch {
    return null
  }
}

/** GET /api/me/telegram-chat-id — current signed-in person's chat id. */
export default defineEventHandler(async (event) => {
  const personId = await resolveSessionPersonId(event)
  if (!personId) {
    return { data: { linked: false, telegram_chat_id: null } }
  }
  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  const res = await directusFetch<{
    data: { telegram_chat_id?: string | null } | null
  }>(event, `/items/people/${personId}`, {
    accessToken: token,
    query: { fields: 'telegram_chat_id' },
  }).catch(() => ({ data: null }))
  return {
    data: {
      linked: true,
      telegram_chat_id: res.data?.telegram_chat_id ?? null,
    },
  }
})
