import type { H3Event } from 'h3'
import { directusFetch } from './directus'

export interface AttendanceRoleRecipient {
  role: string
  personId: string
  chatId: string
  name: string
}

export interface AttendanceRecipientDirectory {
  branches: Map<string, AttendanceRoleRecipient[]>
  zones: Map<string, AttendanceRoleRecipient[]>
  areas: Map<string, AttendanceRoleRecipient[]>
}

interface BranchRow {
  id: string
  name: string
  zone?: string | null
  area?: string | null
  pastor?: string | null
}
interface ZoneRow {
  id: string
  name: string
  leader?: string | null
  area?: string | null
}
interface AreaRow {
  id: string
  name: string
  overseer?: string | null
}
interface PositionRow {
  id: string
  key: string
  name?: string | null
}
interface AppointmentRow {
  person?: string | null
  position?: string | null
  scope_type?: string | null
  branch?: string | null
  zone?: string | null
  area?: string | null
  status?: string | null
}
interface PersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  telegram_chat_id?: string | null
}
interface UserRow {
  id: string
  person?: string | null
  member_person?: string | null
  telegram_chat_id?: string | null
  status?: string | null
}

function pushUnique(
  map: Map<string, AttendanceRoleRecipient[]>,
  scopeId: string | null | undefined,
  recipient: AttendanceRoleRecipient,
): void {
  if (!scopeId) return
  const list = map.get(String(scopeId)) ?? []
  if (
    list.some((row) => row.chatId === recipient.chatId && row.role === recipient.role)
  ) {
    return
  }
  list.push(recipient)
  map.set(String(scopeId), list)
}

/**
 * Resolve Telegram chat ids for the attendance report recipients:
 * branch pastor + usher + secretary; zonal pastor + usher + secretary;
 * area overseer + usher + secretary.
 */
export async function loadAttendanceReportRecipients(
  event: H3Event,
  token: string,
): Promise<AttendanceRecipientDirectory> {
  const [
    branchesRes,
    zonesRes,
    areasRes,
    positionsRes,
    appointmentsRes,
    peopleRes,
    usersRes,
  ] = await Promise.all([
    directusFetch<{ data: BranchRow[] }>(event, '/items/branches', {
      accessToken: token,
      query: { fields: 'id,name,zone,area,pastor', limit: -1 },
    }).catch(() => ({ data: [] as BranchRow[] })),
    directusFetch<{ data: ZoneRow[] }>(event, '/items/zones', {
      accessToken: token,
      query: { fields: 'id,name,leader,area', limit: -1 },
    }).catch(() => ({ data: [] as ZoneRow[] })),
    directusFetch<{ data: AreaRow[] }>(event, '/items/areas', {
      accessToken: token,
      query: { fields: 'id,name,overseer', limit: -1 },
    }).catch(() => ({ data: [] as AreaRow[] })),
    directusFetch<{ data: PositionRow[] }>(event, '/items/leadership_positions', {
      accessToken: token,
      query: {
        filter: { key: { _in: ['usher', 'secretary'] } },
        fields: 'id,key,name',
        limit: -1,
      },
    }).catch(() => ({ data: [] as PositionRow[] })),
    directusFetch<{ data: AppointmentRow[] }>(event, '/items/leadership_appointments', {
      accessToken: token,
      query: {
        filter: { status: { _eq: 'current' } },
        fields: 'person,position,scope_type,branch,zone,area,status',
        limit: -1,
      },
    }).catch(() => ({ data: [] as AppointmentRow[] })),
    directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: { telegram_chat_id: { _nnull: true } },
        fields: 'id,first_name,last_name,telegram_chat_id',
        limit: -1,
      },
    }).catch(() => ({ data: [] as PersonRow[] })),
    directusFetch<{ data: UserRow[] }>(event, '/users', {
      accessToken: token,
      query: {
        fields: 'id,person,member_person,telegram_chat_id,status',
        limit: -1,
      },
    }).catch(() => ({ data: [] as UserRow[] })),
  ])

  const chatIdsByPerson = new Map<string, Set<string>>()
  const namesByPerson = new Map<string, string>()
  for (const person of peopleRes.data ?? []) {
    const chat = String(person.telegram_chat_id ?? '').trim()
    if (!/^-?\d{6,20}$/.test(chat)) continue
    const id = String(person.id)
    const set = chatIdsByPerson.get(id) ?? new Set<string>()
    set.add(chat)
    chatIdsByPerson.set(id, set)
    namesByPerson.set(
      id,
      [person.first_name, person.last_name].filter(Boolean).join(' ').trim() || 'Person',
    )
  }
  for (const user of usersRes.data ?? []) {
    const chat = String(user.telegram_chat_id ?? '').trim()
    if (!/^-?\d{6,20}$/.test(chat)) continue
    if (user.status && !['active', 'published'].includes(String(user.status))) continue
    for (const personId of [user.person, user.member_person]) {
      if (!personId) continue
      const id = String(personId)
      const set = chatIdsByPerson.get(id) ?? new Set<string>()
      set.add(chat)
      chatIdsByPerson.set(id, set)
    }
  }
  const positionKey = new Map(
    (positionsRes.data ?? []).map((p) => [String(p.id), String(p.key)]),
  )
  const roleName = (key: string) =>
    key === 'secretary' ? 'Secretary' : key === 'usher' ? 'Usher' : key
  const recipientsFor = (personId: string | null | undefined, role: string) => {
    if (!personId) return [] as AttendanceRoleRecipient[]
    const id = String(personId)
    return [...(chatIdsByPerson.get(id) ?? [])].map((chatId) => ({
      role,
      personId: id,
      chatId,
      name: namesByPerson.get(id) ?? role,
    }))
  }

  const branches = new Map<string, AttendanceRoleRecipient[]>()
  const zones = new Map<string, AttendanceRoleRecipient[]>()
  const areas = new Map<string, AttendanceRoleRecipient[]>()

  for (const branch of branchesRes.data ?? []) {
    for (const recipient of recipientsFor(branch.pastor, 'Branch Pastor')) {
      pushUnique(branches, String(branch.id), recipient)
    }
  }
  for (const zone of zonesRes.data ?? []) {
    for (const recipient of recipientsFor(zone.leader, 'Zonal Pastor')) {
      pushUnique(zones, String(zone.id), recipient)
    }
  }
  for (const area of areasRes.data ?? []) {
    for (const recipient of recipientsFor(area.overseer, 'Area Overseer')) {
      pushUnique(areas, String(area.id), recipient)
    }
  }
  for (const appointment of appointmentsRes.data ?? []) {
    const key = positionKey.get(String(appointment.position ?? ''))
    if (!key) continue
    const scopeType = String(appointment.scope_type ?? '')
    if (scopeType === 'branch') {
      for (const recipient of recipientsFor(
        appointment.person,
        `Branch ${roleName(key)}`,
      )) {
        pushUnique(branches, appointment.branch, recipient)
      }
    } else if (scopeType === 'zone') {
      for (const recipient of recipientsFor(
        appointment.person,
        `Zone ${roleName(key)}`,
      )) {
        pushUnique(zones, appointment.zone, recipient)
      }
    } else if (scopeType === 'area') {
      for (const recipient of recipientsFor(
        appointment.person,
        `Area ${roleName(key)}`,
      )) {
        pushUnique(areas, appointment.area, recipient)
      }
    }
  }
  return { branches, zones, areas }
}
