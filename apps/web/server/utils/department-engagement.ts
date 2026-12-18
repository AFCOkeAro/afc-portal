import type { H3Event } from 'h3'
import { renderGroupAnnouncement, toProperName } from '@afc/shared'
import { directusFetch } from './directus'
import { can, type PortalScope } from './portal'
import { toE164Digits } from './whatsapp-transport'

export interface DepartmentPersonRow {
  person_id: string
  name: string
  first_name: string
  last_name: string
  role: string
  phone: string | null
  household: string | null
  date_of_birth: string | null
}

export interface DepartmentRecipient {
  person_id: string
  name: string
  role: string
  phone: string | null
  message: string
  whatsapp_url: string | null
}

export async function loadDepartmentMemberPeople(
  event: H3Event,
  token: string,
  departmentId: string,
): Promise<DepartmentPersonRow[]> {
  const links = await directusFetch<{
    data: Array<{ people?: string | null; role?: string | null }>
  }>(event, '/items/people_departments', {
    accessToken: token,
    query: {
      filter: { departments: { _eq: departmentId }, status: { _eq: 'active' } },
      fields: 'people,role',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  const roleByPerson = new Map<string, string>()
  for (const link of links.data ?? []) {
    if (link.people) roleByPerson.set(String(link.people), String(link.role ?? 'member'))
  }
  const personIds = [...roleByPerson.keys()]
  if (personIds.length === 0) return []
  const people: DepartmentPersonRow[] = []
  for (let i = 0; i < personIds.length; i += 100) {
    const chunk = personIds.slice(i, i + 100)
    const res = await directusFetch<{
      data: Array<{
        id: string
        first_name?: string | null
        last_name?: string | null
        preferred_name?: string | null
        phone?: string | null
        household?: string | null
        date_of_birth?: string | null
      }>
    }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: { id: { _in: chunk } },
        fields: 'id,first_name,last_name,preferred_name,phone,household,date_of_birth',
        limit: 100,
      },
    }).catch(() => ({ data: [] }))
    for (const row of res.data ?? []) {
      const id = String(row.id)
      const first = toProperName(row.first_name ?? '')
      const last = toProperName(row.last_name ?? '')
      const preferred = toProperName(row.preferred_name ?? '')
      const name = [last, preferred || first].filter(Boolean).join(' ').trim() || 'Member'
      people.push({
        person_id: id,
        name,
        first_name: first,
        last_name: last,
        role: roleByPerson.get(id) ?? 'member',
        phone: row.phone ? String(row.phone) : null,
        household: row.household ? String(row.household) : null,
        date_of_birth: row.date_of_birth ? String(row.date_of_birth) : null,
      })
    }
  }
  return people.sort((a, b) => a.name.localeCompare(b.name))
}

export function isDepartmentLeaderRole(role: string): boolean {
  return ['leader', 'assistant', 'treasurer', 'secretary'].includes(role)
}

export async function canManageDepartmentAnnouncements(
  event: H3Event,
  scope: PortalScope,
  token: string,
  departmentId: string,
): Promise<boolean> {
  if (can(scope, 'departments', 'update') || can(scope, 'announcements', 'create')) {
    return true
  }
  const personId = scope.session.user.personId
  if (!personId) return false
  const res = await directusFetch<{
    data: Array<{ role?: string | null }>
  }>(event, '/items/people_departments', {
    accessToken: token,
    query: {
      filter: {
        departments: { _eq: departmentId },
        people: { _eq: personId },
        status: { _eq: 'active' },
      },
      fields: 'role',
      limit: 1,
    },
  }).catch(() => ({ data: [] }))
  return isDepartmentLeaderRole(String(res.data?.[0]?.role ?? ''))
}

export function buildDepartmentRecipients(
  members: DepartmentPersonRow[],
  body: string,
  options: {
    audience?: 'members' | 'leadership'
    variables?: Record<string, string>
  } = {},
): { recipients: DepartmentRecipient[]; missing_phone_count: number } {
  const audience = options.audience ?? 'members'
  const selected = members.filter((member) =>
    audience === 'leadership' ? member.role !== 'member' : true,
  )
  let missing = 0
  const recipients: DepartmentRecipient[] = selected.map((member) => {
    const message = renderGroupAnnouncement(body, {
      ...(options.variables ?? {}),
      name: member.first_name || member.name,
    })
    const phone = member.phone ? String(member.phone).trim() : ''
    const digits = toE164Digits(phone)
    if (digits.length < 7) missing += 1
    return {
      person_id: member.person_id,
      name: member.name,
      role: member.role,
      phone: phone || null,
      message,
      whatsapp_url:
        digits.length >= 7
          ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
          : null,
    }
  })
  return { recipients, missing_phone_count: missing }
}
