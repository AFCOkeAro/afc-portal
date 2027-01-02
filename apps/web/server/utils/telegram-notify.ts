import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { isEmailBlockedForSend } from './email-bounces'
import { telegramConfigFromRuntime } from './telegram'
import { loadTelegramRecipients } from './telegram-recipients'
import {
  sendTelegramChatMessage,
  telegramBotServerToken,
  telegramSiteUrl,
} from './telegram-bot'
import { formatFriendlyDate, formatFriendlyDateTime } from '@afc/shared'

/**
 * Immediate Telegram notifications (Dec 2026): new task assignments and
 * request/approval steps go to the concerned profiles' chat ids. Best-effort
 * by design — a Telegram failure must never block or roll back the write.
 */

export async function sendTelegramTextToChatIds(
  event: H3Event,
  chatIds: Iterable<string>,
  text: string,
  extra: Record<string, unknown> = {},
): Promise<string[]> {
  const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
  if (!cfg.token) return []
  const unique = [...new Set([...chatIds].filter((id) => /^-?\d{6,20}$/.test(id)))]
  if (unique.length === 0) return []
  const results = await Promise.allSettled(
    unique.map((chatId) => sendTelegramChatMessage(cfg.token, chatId, text, extra)),
  )
  return unique.filter((_chatId, index) => {
    const result = results[index]
    return result?.status === 'fulfilled' && result.value.ok
  })
}

async function sendToChatIds(
  event: H3Event,
  chatIds: Iterable<string>,
  text: string,
): Promise<number> {
  return (await sendTelegramTextToChatIds(event, chatIds, text)).length
}

async function sendBranchSubmissionEmails(
  event: H3Event,
  emails: string[],
  input: { title: string; branchName: string; lines: string[]; path: string },
): Promise<number> {
  const recipients = [
    ...new Set(
      emails
        .map((email) => String(email ?? '').trim())
        .filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),
    ),
  ]
  if (recipients.length === 0) return 0
  const deliverable: string[] = []
  for (const recipient of recipients) {
    if ((await isEmailBlockedForSend(event, recipient)).blocked) continue
    deliverable.push(recipient)
  }
  if (deliverable.length === 0) return 0
  const host = String(process.env.NUXT_SMTP_HOST ?? '')
  const port = Number(process.env.NUXT_SMTP_PORT ?? 587)
  const user = String(process.env.NUXT_SMTP_USER ?? '')
  const password = String(process.env.NUXT_SMTP_PASSWORD ?? '')
  if (!host || !user || !password) return 0
  const from = String(
    process.env.NUXT_TICKET_FROM ?? 'YDD Lagos North <events@afcokearo.org>',
  )
  const link = telegramPortalLink(event, input.path)
  const text = [
    input.title,
    `Branch: ${input.branchName}`,
    '',
    ...input.lines,
    '',
    `Open: ${link}`,
  ].join('\n')
  try {
    const nodemailer = await import('nodemailer')
    const transporter = nodemailer.default.createTransport({
      host,
      port,
      secure: String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() === 'true',
      auth: { user, pass: password },
    })
    await transporter.sendMail({
      from,
      to: deliverable.join(', '),
      subject: `${input.title} — ${input.branchName}`,
      text,
      html: `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#111;max-width:680px;margin:0 auto"><h2>${escapeTelegramHtml(input.title)}</h2><p><strong>${escapeTelegramHtml(input.branchName)}</strong></p><p>${input.lines
        .map((line) => escapeTelegramHtml(line))
        .join(
          '<br>',
        )}</p><p><a href="${escapeTelegramHtml(link)}">Open in the portal</a></p></div>`,
    })
    return deliverable.length
  } catch {
    return 0
  }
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
/** Notify a newcomer's follow-up officer when assigned or when the date changes. */
export async function notifyVisitorFollowUpOfficer(
  event: H3Event,
  input: {
    officerPersonId?: string | null
    visitorId?: string | null
    visitorName: string
    branchName?: string | null
    nextFollowUpDate?: string | null
    assigned?: boolean
  },
): Promise<number> {
  const officer = String(input.officerPersonId ?? '').trim()
  if (!officer) return 0
  const lines = [
    input.assigned
      ? `You have been assigned to follow up ${input.visitorName}.`
      : `Follow-up update: ${input.visitorName}.`,
    ...(input.branchName ? [`Branch: ${input.branchName}`] : []),
    input.nextFollowUpDate
      ? `Next follow-up: ${formatFriendlyDate(input.nextFollowUpDate)}`
      : 'No follow-up date set yet — please schedule the next contact.',
    `Open: ${telegramPortalLink(event, input.visitorId ? `/visitors/${input.visitorId}` : '/visitors')}`,
  ]
  return notifyTelegramPeople(event, [officer], lines.join('\n')).catch(() => 0)
}

/** Queue a best-effort follow-up notice without delaying the write response. */
export function notifyNewcomerFollowUpAssigned(
  event: H3Event,
  visitorId: string,
  officerPersonId: string | null | undefined,
  visitorName: string,
  nextFollowUpDate: string | null | undefined,
): void {
  if (!officerPersonId) return
  void notifyVisitorFollowUpOfficer(event, {
    officerPersonId,
    visitorId,
    visitorName,
    nextFollowUpDate: nextFollowUpDate ?? null,
    assigned: true,
  }).catch(() => 0)
}

/** Notify a person who has just been added to the youth officer register. */
export function notifyYouthOfficerAdded(
  event: H3Event,
  personId: string,
  officer: Record<string, unknown> | undefined,
): void {
  const place = officer?.branch_name ?? officer?.zone_name ?? officer?.area_name ?? ''
  const roleLabel = String(officer?.role ?? 'youth officer').replace(/_/g, ' ')
  void notifyTelegramPeople(
    event,
    [personId],
    [
      'You have been added as a youth officer.',
      `Role: ${roleLabel}${place ? ` · ${place}` : ''}`,
      `Open: ${telegramPortalLink(event, '/youth/trackers/officers')}`,
    ].join('\n'),
  ).catch(() => 0)
}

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
    const when = input.startAt ? formatFriendlyDateTime(input.startAt) : ''
    return notifyTelegramDepartmentLeaders(event, {
      departmentIds,
      text: [
        '📅 New event published',
        input.title,
        ...(when ? [`When: ${when}`] : []),
        ...(input.location ? [`Venue: ${input.location}`] : []),
        `Open: ${telegramPortalLink(event, `/events/${input.eventId}`)}`,
      ].join('\n'),
    })
  } catch {
    return 0
  }
}

export interface BranchSubmissionContact {
  name: string
  phone: string
  role: string
}
export interface BranchSubmissionAudience {
  branchName: string
  zoneName: string | null
  chatIds: string[]
  /** People without a Telegram chat id, for the email fallback copy. */
  emails: string[]
  contacts: BranchSubmissionContact[]
}

/** Escape legacy Markdown metacharacters in dynamic Telegram message text. */
export function escapeTelegramMarkdown(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/([_*`]|\[)/g, '\\$1')
}

function escapeTelegramHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function telHref(phone: string): string {
  let digits = String(phone ?? '').replace(/[^0-9+]/g, '')
  if (digits.startsWith('0') && digits.length === 11) digits = `+234${digits.slice(1)}`
  else if (!digits.startsWith('+')) digits = `+${digits.replace(/^234/, '234')}`
  return `tel:${digits}`
}

function branchPhoneMatchKey(value: unknown): string {
  const digits = String(value ?? '').replace(/\D/g, '')
  return digits.length >= 10 ? digits.slice(-10) : ''
}

interface UsherContact {
  personId: string
  role: string
}

async function loadUsherPositionIds(event: H3Event, token: string): Promise<string[]> {
  const positions = await directusFetch<{
    data: Array<{ id: string; key?: string | null; name?: string | null }>
  }>(event, '/items/leadership_positions', {
    accessToken: token,
    query: { fields: 'id,key,name', limit: -1 },
  }).catch(() => ({
    data: [] as Array<{ id: string; key?: string | null; name?: string | null }>,
  }))
  return (positions.data ?? [])
    .filter((row) => `${row.key ?? ''} ${row.name ?? ''}`.toLowerCase().includes('usher'))
    .map((row) => String(row.id))
}

interface UsherAppointmentRow {
  person?: string | null
  assistant_person?: string | null
  scope_type?: string | null
}

async function loadUsherAppointmentContacts(
  event: H3Event,
  token: string,
  branchId: string,
  zoneId: string | null,
  positionIds: string[],
): Promise<UsherContact[]> {
  const appointmentOr = [
    { scope_type: { _eq: 'branch' }, branch: { _eq: branchId } },
    ...(zoneId ? [{ scope_type: { _eq: 'zone' }, zone: { _eq: zoneId } }] : []),
  ]
  const response = await directusFetch<{ data: UsherAppointmentRow[] }>(
    event,
    '/items/leadership_appointments',
    {
      accessToken: token,
      query: {
        filter: {
          status: { _eq: 'current' },
          position: { _in: positionIds },
          _or: appointmentOr,
        },
        fields: 'person,assistant_person,scope_type',
        limit: 200,
      },
    },
  ).catch(() => ({ data: [] as UsherAppointmentRow[] }))
  const contacts: UsherContact[] = []
  for (const row of response.data ?? []) {
    if (row.person) {
      contacts.push({
        personId: String(row.person),
        role: row.scope_type === 'zone' ? 'Zone usher' : 'Branch usher',
      })
    }
    if (row.assistant_person) {
      contacts.push({
        personId: String(row.assistant_person),
        role: 'Assistant usher',
      })
    }
  }
  return contacts
}

function hasUsherWorkerRole(value: unknown): boolean {
  const roles = Array.isArray(value)
    ? value.map((role) => String(role ?? '').toLowerCase())
    : [String(value ?? '').toLowerCase()]
  return roles.some((role) => role.includes('usher'))
}

async function loadUsherWorkerContacts(
  event: H3Event,
  token: string,
  branchId: string,
): Promise<UsherContact[]> {
  const response = await directusFetch<{
    data: Array<{ id: string; worker_roles?: unknown }>
  }>(event, '/items/people', {
    accessToken: token,
    query: {
      filter: {
        branch: { _eq: branchId },
        status: { _eq: 'active' },
        worker_roles: { _nnull: true },
      },
      fields: 'id,worker_roles',
      limit: -1,
    },
  }).catch(() => ({ data: [] as Array<{ id: string; worker_roles?: unknown }> }))
  return (response.data ?? [])
    .filter((person) => hasUsherWorkerRole(person.worker_roles))
    .map((person) => ({ personId: String(person.id), role: 'Branch usher' }))
}

async function loadUsherContacts(
  event: H3Event,
  token: string,
  branchId: string,
  zoneId: string | null,
): Promise<UsherContact[]> {
  try {
    const positionIds = await loadUsherPositionIds(event, token)
    const [appointments, workers] = await Promise.all([
      positionIds.length > 0
        ? loadUsherAppointmentContacts(event, token, branchId, zoneId, positionIds)
        : Promise.resolve([] as UsherContact[]),
      loadUsherWorkerContacts(event, token, branchId),
    ])
    return [...appointments, ...workers]
  } catch {
    return []
  }
}

/**
 * Who gets a copy of a branch submission: the branch pastor (or acting
 * pastor), the zone leader, the active branch contact (phone match when no
 * pastor is linked), and Telegram-linked zone-scope staff. Youth officers are
 * included ONLY when the caller asks for the youth audience (youth monthly
 * reports/reminders) — weekly attendance and general branch reports must not
 * be sent to youth officers who do not own that task.
 */
export async function loadBranchSubmissionAudience(
  event: H3Event,
  token: string,
  branchId: string,
  options: { includeYouthOfficers?: boolean } = {},
  extra: { includeUshers?: boolean } = {},
): Promise<BranchSubmissionAudience> {
  const includeYouthOfficers = options.includeYouthOfficers === true
  const includeUshers = extra.includeUshers === true
  const branchRes = await directusFetch<{
    data: {
      id: string
      name?: string | null
      zone?: string | null
      pastor?: string | null
      pastor_acting?: boolean | null
      phone?: string | null
    } | null
  }>(event, `/items/branches/${branchId}`, {
    accessToken: token,
    query: { fields: 'id,name,zone,pastor,pastor_acting,phone' },
  }).catch(() => ({ data: null }))
  const branch = branchRes.data
  if (!branch)
    return { branchName: 'Branch', zoneName: null, chatIds: [], emails: [], contacts: [] }
  const zoneId = branch.zone ? String(branch.zone) : null
  const [zoneRes, officersRes, contactRes] = await Promise.all([
    zoneId
      ? directusFetch<{
          data: {
            id: string
            name?: string | null
            leader?: string | null
            leader_acting?: boolean | null
          } | null
        }>(event, `/items/zones/${zoneId}`, {
          accessToken: token,
          query: { fields: 'id,name,leader,leader_acting' },
        }).catch(() => ({ data: null }))
      : Promise.resolve({
          data: null as {
            id: string
            name?: string | null
            leader?: string | null
            leader_acting?: boolean | null
          } | null,
        }),
    directusFetch<{
      data: Array<{
        person?: string | null
        scope_level?: string | null
        zone?: string | null
        branch?: string | null
      }>
    }>(event, '/items/youth_officers', {
      accessToken: token,
      query: {
        filter: { status: { _in: ['active', 'acting'] } },
        fields: 'person,scope_level,zone,branch',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        person?: string | null
        scope_level?: string | null
        zone?: string | null
        branch?: string | null
      }>,
    })),
    (() => {
      const key = branchPhoneMatchKey(branch.phone)
      if (!key)
        return Promise.resolve({
          data: [] as Array<{
            id: string
            phone?: string | null
            branch?: string | null
          }>,
        })
      return directusFetch<{
        data: Array<{ id: string; phone?: string | null; branch?: string | null }>
      }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: { status: { _eq: 'active' }, phone: { _nnull: true } },
          fields: 'id,phone,branch',
          limit: -1,
        },
      }).catch(() => ({
        data: [] as Array<{
          id: string
          phone?: string | null
          branch?: string | null
        }>,
      }))
    })(),
  ])
  const personIds = new Set<string>()
  const roleByPerson = new Map<string, string>()
  if (branch.pastor) {
    const id = String(branch.pastor)
    personIds.add(id)
    roleByPerson.set(
      id,
      branch.pastor_acting === true ? 'Acting branch pastor' : 'Branch pastor',
    )
  }
  if (zoneRes.data?.leader) {
    const id = String(zoneRes.data.leader)
    personIds.add(id)
    roleByPerson.set(
      id,
      zoneRes.data.leader_acting === true ? 'Acting zone leader' : 'Zone leader',
    )
  }
  if (!branch.pastor && branchPhoneMatchKey(branch.phone)) {
    const key = branchPhoneMatchKey(branch.phone)
    const matches = (contactRes.data ?? []).filter(
      (row) =>
        branchPhoneMatchKey(row.phone) === key && String(row.branch ?? '') === branchId,
    )
    // Only an unambiguous same-branch phone match is treated as the branch
    // contact; shared office numbers never fan out to unrelated members.
    if (matches.length === 1 && matches[0]?.id) {
      const id = String(matches[0].id)
      personIds.add(id)
      if (!roleByPerson.has(id)) roleByPerson.set(id, 'Branch contact')
    }
  }
  if (includeUshers) {
    const contacts = await loadUsherContacts(event, token, branchId, zoneId)
    for (const contact of contacts) {
      personIds.add(contact.personId)
      if (!roleByPerson.has(contact.personId)) {
        roleByPerson.set(contact.personId, contact.role)
      }
    }
  }
  const officerPersonIds = new Set<string>()
  for (const officer of officersRes.data ?? []) {
    if (officer.person) officerPersonIds.add(String(officer.person))
    if (!includeYouthOfficers || !officer.person) continue
    if (
      officer.scope_level === 'zone' &&
      zoneId &&
      String(officer.zone ?? '') === zoneId
    ) {
      personIds.add(String(officer.person))
      if (!roleByPerson.has(String(officer.person)))
        roleByPerson.set(String(officer.person), 'Zone youth officer')
    } else if (
      officer.scope_level === 'branch' &&
      String(officer.branch ?? '') === branchId
    ) {
      personIds.add(String(officer.person))
      if (!roleByPerson.has(String(officer.person)))
        roleByPerson.set(String(officer.person), 'Branch youth officer')
    }
  }
  const chatIds = new Set<string>()
  const emails = new Set<string>()
  const contacts: BranchSubmissionContact[] = []
  if (personIds.size > 0) {
    const ids = [...personIds]
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      const people = await directusFetch<{
        data: Array<{
          id: string
          first_name?: string | null
          last_name?: string | null
          telegram_chat_id: string | null
          email?: string | null
          phone?: string | null
        }>
      }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: { id: { _in: chunk } },
          fields: 'id,first_name,last_name,telegram_chat_id,email,phone',
          limit: 100,
        },
      }).catch(() => ({
        data: [] as Array<{
          id: string
          first_name?: string | null
          last_name?: string | null
          telegram_chat_id: string | null
          email?: string | null
          phone?: string | null
        }>,
      }))
      for (const row of people.data ?? []) {
        const id = String(row.id)
        if (row.telegram_chat_id) chatIds.add(String(row.telegram_chat_id).trim())
        else if (row.email) emails.add(String(row.email).trim())
        if (row.phone) {
          contacts.push({
            name:
              [row.first_name, row.last_name].filter(Boolean).join(' ').trim() ||
              'Leader',
            phone: String(row.phone).trim(),
            role: roleByPerson.get(id) ?? 'Leader',
          })
        }
      }
    }
  }
  const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
  if (cfg.token) {
    const recipients = await loadTelegramRecipients(event, token, cfg).catch(() => [])
    for (const recipient of recipients) {
      if (recipient.source !== 'profile') continue
      if (!recipient.branchIds || !recipient.branchIds.includes(branchId)) continue
      if (!/\(Zone\)$/.test(recipient.scopeLabel)) continue
      if (
        !includeYouthOfficers &&
        recipient.personId &&
        officerPersonIds.has(String(recipient.personId))
      ) {
        continue
      }
      chatIds.add(recipient.chatId)
    }
  }
  return {
    branchName: String(branch.name ?? 'Branch'),
    zoneName: zoneRes.data?.name ? String(zoneRes.data.name) : null,
    chatIds: [...chatIds],
    emails: [...emails],
    contacts,
  }
}

/** Best-effort Telegram/email copy to the branch pastor and zonal leaders. */
export async function notifyBranchSubmission(
  event: H3Event,
  input: {
    branchId: string
    title: string
    lines?: string[]
    path: string
    /** Include branch/zone youth officers (only for youth reports/reminders). */
    includeYouthOfficers?: boolean
    /** Include branch/zone ushers (for attendance reminders). */
    includeUshers?: boolean
  },
): Promise<number> {
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const audience = await loadBranchSubmissionAudience(
      event,
      token,
      input.branchId,
      { includeYouthOfficers: input.includeYouthOfficers === true },
      { includeUshers: input.includeUshers === true },
    )
    let sent = 0
    if (audience.chatIds.length > 0) {
      const contactLines = audience.contacts.map(
        (contact) =>
          `• ${escapeTelegramMarkdown(contact.role)}: ${escapeTelegramMarkdown(contact.name)} — [${contact.phone}](${telHref(contact.phone)})`,
      )
      const text = [
        `📋 ${escapeTelegramMarkdown(input.title)}`,
        `Branch: ${escapeTelegramMarkdown(audience.branchName)}${
          audience.zoneName ? ` · ${escapeTelegramMarkdown(audience.zoneName)} Zone` : ''
        }`,
        ...(input.lines ?? []).map((line) => escapeTelegramMarkdown(line)),
        ...(contactLines.length > 0 ? ['', 'Contacts:', ...contactLines] : []),
        `Open: ${telegramPortalLink(event, input.path)}`,
      ].join('\n')
      sent += (
        await sendTelegramTextToChatIds(event, audience.chatIds, text, {
          parse_mode: 'Markdown',
        })
      ).length
    }
    if (audience.emails.length > 0) {
      sent += await sendBranchSubmissionEmails(event, audience.emails, {
        title: input.title,
        branchName: audience.branchName,
        lines: [
          ...(input.lines ?? []),
          ...(audience.contacts.length > 0
            ? [
                '',
                'Contacts:',
                ...audience.contacts.map(
                  (contact) => `${contact.role}: ${contact.name} — ${contact.phone}`,
                ),
              ]
            : []),
        ],
        path: input.path,
      })
    }
    return sent
  } catch {
    return 0
  }
}

/**
 * Best-effort notification for a new private speaker registration.
 * Branch programmes use the same audience as other branch submissions
 * (pastor, zone leader, branch contact, zone staff; no youth officers) with
 * the email fallback. Area-wide programmes (no branch) notify event
 * collaborators holding the speakers area; if none are assigned, Telegram
 * profiles with area-wide scope (branchIds === null) are notified.
 */
export async function notifySpeakerRegistration(
  event: H3Event,
  input: {
    eventId: string
    eventTitle: string
    branchId?: string | null
    speakerName: string
    sex: string
    email: string
    phone: string
    registrationRole?: 'speaker' | 'guest'
    guestName?: string | null
  },
): Promise<number> {
  const roleLabel = input.registrationRole === 'guest' ? 'Guest / Assistant' : 'Speaker'
  const lines = [
    `Event: ${input.eventTitle}`,
    `${roleLabel}: ${input.speakerName}`,
    ...(input.guestName && input.registrationRole !== 'guest'
      ? [`Guest / Assistant: ${input.guestName}`]
      : []),
    `Sex: ${input.sex === 'male' ? 'Male' : 'Female'}`,
    `Phone: ${input.phone}`,
    `Email: ${input.email}`,
    'Status: pending — review and book in the Speakers tab',
  ]
  const path = `/events/${input.eventId}?tab=speakers`
  if (input.branchId) {
    return notifyBranchSubmission(event, {
      branchId: input.branchId,
      title: 'New speaker registration',
      lines,
      path,
    })
  }
  try {
    const token = await telegramBotServerToken(event)
    if (!token) return 0
    const collaborators = await directusFetch<{
      data: Array<{ person?: string | null; areas?: unknown }>
    }>(event, '/items/event_collaborators', {
      accessToken: token,
      query: {
        filter: { event: { _eq: input.eventId } },
        fields: 'person,areas',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{ person?: string | null; areas?: unknown }>,
    }))
    const personIds = collaborators.data
      .filter(
        (row) => Array.isArray(row.areas) && row.areas.map(String).includes('speakers'),
      )
      .map((row) => row.person)
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
    const text = [
      '🎤 New speaker registration',
      ...lines,
      `Open: ${telegramPortalLink(event, path)}`,
    ].join('\n')
    if (personIds.length > 0) {
      return notifyTelegramPeople(event, personIds, text)
    }
    const cfg = telegramConfigFromRuntime(useRuntimeConfig(event))
    if (!cfg.token) return 0
    const recipients = await loadTelegramRecipients(event, token, cfg).catch(() => [])
    const chatIds = recipients
      .filter(
        (recipient) => recipient.source === 'profile' && recipient.branchIds === null,
      )
      .map((recipient) => recipient.chatId)
    return (await sendTelegramTextToChatIds(event, chatIds, text)).length
  } catch {
    return 0
  }
}
