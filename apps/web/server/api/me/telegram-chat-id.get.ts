import { directusFetch } from '../../utils/directus'
import { readSession } from '../../utils/session'

async function resolveSessionTarget(
  event: import('h3').H3Event,
): Promise<{ kind: 'person' | 'user'; id: string } | null> {
  const session = await readSession(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Sign in to continue' })
  }
  if (session.session.user.personId) {
    return { kind: 'person', id: String(session.session.user.personId) }
  }
  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token) return null
  try {
    const res = await directusFetch<{
      data: { person?: string | null; member_person?: string | null } | null
    }>(event, `/users/${session.session.user.id}`, {
      accessToken: token,
      query: { fields: 'person,member_person' },
    })
    const personId = res.data?.person ?? res.data?.member_person
    if (personId) return { kind: 'person', id: String(personId) }
    return { kind: 'user', id: String(session.session.user.id) }
  } catch {
    return { kind: 'user', id: String(session.session.user.id) }
  }
}

/** GET /api/me/telegram-chat-id — current signed-in person/staff chat id. */
export default defineEventHandler(async (event) => {
  const target = await resolveSessionTarget(event)
  if (!target) {
    return { data: { linked: false, telegram_chat_id: null } }
  }
  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  const path =
    target.kind === 'person' ? `/items/people/${target.id}` : `/users/${target.id}`
  const res = await directusFetch<{
    data: { telegram_chat_id?: string | null } | null
  }>(event, path, {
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
