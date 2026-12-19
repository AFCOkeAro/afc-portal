import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { telegramConfigFromRuntime } from './telegram'
import { loadTelegramRecipients } from './telegram-recipients'
import {
  sendTelegramChatMessage,
  telegramBotServerToken,
  telegramSiteUrl,
} from './telegram-bot'

/**
 * Immediate Telegram notifications (Dec 2026): new task assignments and
 * request/approval steps go to the concerned profiles' chat ids. Best-effort
 * by design — a Telegram failure must never block or roll back the write.
 */

async function sendToChatIds(
  event: H3Event,
  chatIds: Iterable<string>,
  text: string,
): Promise<number> {
  const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
  if (!cfg.token) return 0
  const unique = [...new Set([...chatIds].filter((id) => /^-?\d{6,20}$/.test(id)))]
  if (unique.length === 0) return 0
  const results = await Promise.allSettled(
    unique.map((chatId) => sendTelegramChatMessage(cfg.token, chatId, text)),
  )
  return results.filter((result) => result.status === 'fulfilled' && result.value.ok)
    .length
}

export async function notifyTelegramPeople(
  event: H3Event,
  personIds: Array<string | null | undefined>,
  text: string,
): Promise<number> {
  const ids = [...new Set(personIds.filter((id): id is string => Boolean(id)))]
  if (ids.length === 0) return 0
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const chatIds = new Set<string>()
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      const res = await directusFetch<{
        data: Array<{ telegram_chat_id: string | null }>
      }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: { id: { _in: chunk }, telegram_chat_id: { _nnull: true } },
          fields: 'telegram_chat_id',
          limit: 100,
        },
      })
      for (const row of res.data ?? []) {
        if (row.telegram_chat_id) chatIds.add(String(row.telegram_chat_id).trim())
      }
    }
    return await sendToChatIds(event, chatIds, text)
  } catch {
    return 0
  }
}

export async function notifyTelegramUser(
  event: H3Event,
  userId: string | null | undefined,
  text: string,
): Promise<number> {
  if (!userId) return 0
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const res = await directusFetch<{
      data: { person?: string | null; member_person?: string | null } | null
    }>(event, `/users/${userId}`, {
      accessToken: token,
      query: { fields: 'person,member_person' },
    })
    return notifyTelegramPeople(
      event,
      [res.data?.person ?? null, res.data?.member_person ?? null],
      text,
    )
  } catch {
    return 0
  }
}

export async function notifyTelegramPersonOrUser(
  event: H3Event,
  input: { personId?: string | null; userId?: string | null },
  text: string,
): Promise<number> {
  if (input.personId) {
    const sent = await notifyTelegramPeople(event, [input.personId], text)
    if (sent > 0) return sent
  }
  if (input.userId) return notifyTelegramUser(event, input.userId, text)
  return 0
}

/** Notify every Telegram-linked profile whose scope covers the branches,
 * plus any explicitly named people (assignee, officer, etc.). */
export async function notifyTelegramScope(
  event: H3Event,
  input: {
    branchIds?: Array<string | null | undefined>
    extraPersonIds?: Array<string | null | undefined>
    text: string
  },
): Promise<number> {
  const branchIds = [
    ...new Set(
      (input.branchIds ?? []).filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      ),
    ),
  ]
  const chatIds = new Set<string>()
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
    if (!cfg.token) return 0
    const recipients = await loadTelegramRecipients(event, token, cfg)
    for (const recipient of recipients) {
      if (recipient.source !== 'profile') continue
      if (
        recipient.branchIds === null ||
        branchIds.length === 0 ||
        recipient.branchIds.some((id) => branchIds.includes(id))
      ) {
        chatIds.add(recipient.chatId)
      }
    }
    const extraIds = [
      ...new Set(
        (input.extraPersonIds ?? []).filter(
          (id): id is string => typeof id === 'string' && id.length > 0,
        ),
      ),
    ]
    if (extraIds.length > 0) {
      for (let i = 0; i < extraIds.length; i += 100) {
        const chunk = extraIds.slice(i, i + 100)
        const res = await directusFetch<{
          data: Array<{ telegram_chat_id: string | null }>
        }>(event, '/items/people', {
          accessToken: token,
          query: {
            filter: { id: { _in: chunk }, telegram_chat_id: { _nnull: true } },
            fields: 'telegram_chat_id',
            limit: 100,
          },
        })
        for (const row of res.data ?? []) {
          if (row.telegram_chat_id) chatIds.add(String(row.telegram_chat_id).trim())
        }
      }
    }
  } catch {
    return 0
  }
  return sendToChatIds(event, chatIds, input.text)
}

export function telegramPortalLink(event: H3Event, path: string): string {
  const base = telegramSiteUrl(event)
  return base ? `${base}${path.startsWith('/') ? path : `/${path}`}` : path
}

const DEPARTMENT_LEADERSHIP_ROLES = ['leader', 'assistant', 'treasurer', 'secretary']

export async function loadDepartmentLeadershipIds(
  event: H3Event,
  token: string,
  departmentIds: string[],
): Promise<string[]> {
  const ids = [...new Set(departmentIds.filter(Boolean))]
  if (ids.length === 0) return []
  const people = new Set<string>()
  const departments = await directusFetch<{
    data: Array<{ id: string; leader_person?: string | null }>
  }>(event, '/items/departments', {
    accessToken: token,
    query: {
      filter: { id: { _in: ids } },
      fields: 'id,leader_person',
      limit: 100,
    },
  }).catch(() => ({ data: [] as Array<{ id: string; leader_person?: string | null }> }))
  for (const row of departments.data ?? []) {
    if (row.leader_person) people.add(String(row.leader_person))
  }
  const links = await directusFetch<{
    data: Array<{ people?: string | null }>
  }>(event, '/items/people_departments', {
    accessToken: token,
    query: {
      filter: {
        departments: { _in: ids },
        status: { _eq: 'active' },
        role: { _in: DEPARTMENT_LEADERSHIP_ROLES },
      },
      fields: 'people',
      limit: -1,
    },
  }).catch(() => ({ data: [] as Array<{ people?: string | null }> }))
  for (const row of links.data ?? []) {
    if (row.people) people.add(String(row.people))
  }
  return [...people]
}

/** Notify the leadership of one or more groups/departments by Telegram. */
export async function notifyTelegramDepartmentLeaders(
  event: H3Event,
  input: {
    departmentIds: Array<string | null | undefined>
    extraPersonIds?: Array<string | null | undefined>
    text: string
  },
): Promise<number> {
  const departmentIds = [
    ...new Set(
      (input.departmentIds ?? []).filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      ),
    ),
  ]
  if (departmentIds.length === 0) return 0
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const leaderIds = await loadDepartmentLeadershipIds(event, token, departmentIds)
    return notifyTelegramPeople(
      event,
      [...leaderIds, ...(input.extraPersonIds ?? [])],
      input.text,
    )
  } catch {
    return 0
  }
}

/** Notify group/department leaders for active groups attached to a person. */
export async function notifyTelegramPersonGroupLeaders(
  event: H3Event,
  personId: string | null | undefined,
  input: { text: (department: { id: string; name: string }) => string },
): Promise<number> {
  if (!personId) return 0
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const links = await directusFetch<{
      data: Array<{ departments?: string | null }>
    }>(event, '/items/people_departments', {
      accessToken: token,
      query: {
        filter: { people: { _eq: personId }, status: { _eq: 'active' } },
        fields: 'departments',
        limit: -1,
      },
    }).catch(() => ({ data: [] as Array<{ departments?: string | null }> }))
    const departmentIds = [
      ...new Set(
        (links.data ?? [])
          .map((row) => (row.departments ? String(row.departments) : ''))
          .filter(Boolean),
      ),
    ]
    if (departmentIds.length === 0) return 0
    const departments = await directusFetch<{
      data: Array<{ id: string; name?: string | null }>
    }>(event, '/items/departments', {
      accessToken: token,
      query: {
        filter: { id: { _in: departmentIds } },
        fields: 'id,name',
        limit: 100,
      },
    }).catch(() => ({ data: [] as Array<{ id: string; name?: string | null }> }))
    let sent = 0
    for (const department of departments.data ?? []) {
      const id = String(department.id)
      const name = String(department.name ?? 'Group')
      sent += await notifyTelegramDepartmentLeaders(event, {
        departmentIds: [id],
        text: input.text({ id, name }),
      })
    }
    return sent
  } catch {
    return 0
  }
}

/** Notify group/department leaders in an event's branch (or all in its area). */
export async function notifyTelegramEventPublished(
  event: H3Event,
  input: {
    eventId: string
    title: string
    startAt?: string | null
    location?: string | null
    branchId?: string | null
    areaId?: string | null
  },
): Promise<number> {
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const departmentsRes = await directusFetch<{
      data: Array<{ id: string; branch?: string | null; area?: string | null }>
    }>(event, '/items/departments', {
      accessToken: token,
      query: {
        filter: { status: { _eq: 'active' } },
        fields: 'id,branch,area',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{ id: string; branch?: string | null; area?: string | null }>,
    }))
    const branch = input.branchId ?? null
    const area = input.areaId ?? null
    const departmentIds = (departmentsRes.data ?? [])
      .filter((row) => {
        if (branch) {
          return (
            String(row.branch ?? '') === branch ||
            (!row.branch && (!area || !row.area || String(row.area) === area))
          )
        }
        if (area) return !row.area || String(row.area) === area
        return true
      })
      .map((row) => String(row.id))
    if (departmentIds.length === 0) return 0
    const when = input.startAt
      ? new Date(input.startAt).toLocaleDateString('en-NG', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Africa/Lagos',
        })
      : ''
    return notifyTelegramDepartmentLeaders(event, {
      departmentIds,
      text: [
        '📅 New event published',
        input.title,
        ...(when ? [`When: ${when}`] : []),
        ...(input.location ? [`Venue: ${input.location}`] : []),
        `Open: ${telegramPortalLink(event, `/events/${input.eventId}`)}`,
      ].join('\\n'),
    })
  } catch {
    return 0
  }
}
