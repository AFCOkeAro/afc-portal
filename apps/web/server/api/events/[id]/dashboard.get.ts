import { createError, defineEventHandler } from 'h3'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  mergeFilters,
  requireCan,
  scopeFilter,
} from '../../../utils/portal'
import { loadAccommodation } from '../../../utils/accommodation'
import { directusFetch } from '../../../utils/directus'
import { inviteCapabilities } from '../../../utils/event-invites'

/**
 * GET /api/events/:id/dashboard — one aggregated payload for the event
 * dashboard tab: team allocation, accommodation occupancy, communications
 * per platform and status (logged sends only), registration vs check-in,
 * age-group and gender breakdowns, plus invitations and flyers.
 *
 * Staff-only aggregate counts (no PII rows): the event itself is
 * scope-checked, invitations stay behind the invite read capability, and a
 * section that cannot load resolves to null instead of failing the whole
 * payload.
 */

interface TeamRow {
  id: string
  name: string | null
  color_name: string | null
  color_hex: string | null
}

interface RegistrationRow {
  id: string
  registration_status: string
  age_group: string | null
  team: string | null
  person: string | null
  branch: string | null
}

export interface BranchSegment {
  male: number
  female: number
  unspecified: number
  total: number
}

export interface BranchAttendedRow {
  teens: BranchSegment
  youth: BranchSegment
  adult: BranchSegment
  children: BranchSegment
  na: BranchSegment
  total: number
}

export interface BranchRegistrationRow {
  branchId: string | null
  branchName: string
  zoneId: string | null
  zoneName: string
  teens: BranchSegment
  youth: BranchSegment
  adult: BranchSegment
  children: BranchSegment
  na: BranchSegment
  total: number
  /** Attended registrations by the same age/sex segments (Dec 2026). */
  attended: BranchAttendedRow
}

function emptySegment(): BranchSegment {
  return { male: 0, female: 0, unspecified: 0, total: 0 }
}

function ageBucket(
  ageGroup: string | null,
): 'teens' | 'youth' | 'adult' | 'children' | 'na' {
  const age = String(ageGroup ?? '').toLowerCase()
  if (age === 'teen' || age === 'teens') return 'teens'
  if (age === 'youth') return 'youth'
  if (age === 'adult') return 'adult'
  if (age === 'child' || age === 'children') return 'children'
  return 'na'
}

export interface DashboardTeam {
  id: string
  name: string
  color_name: string | null
  color_hex: string | null
  assigned: number
}

export interface DashboardRoom {
  id: string
  name: string
  capacity: number
  allocated: number
  checked_in: number
}

export interface EventDashboard {
  teams: DashboardTeam[] | null
  unassigned: number | null
  accommodation: {
    enabled: boolean
    rooms: DashboardRoom[] | null
    capacity: number | null
    allocated: number | null
    unallocated: number | null
  }
  comms: {
    total: number
    byChannel: Record<string, number>
    byStatus: Record<string, number>
  } | null
  registrations: {
    total: number
    byStatus: Record<string, number>
    attended: number
  }
  ageGroups: Record<string, number>
  genders: { male: number; female: number; unspecified: number; unknown: number }
  /** Registrations by branch, segmented by age type and sex (Dec 2026). */
  byBranch: BranchRegistrationRow[] | null
  invites: { total: number; whatsapp: number; sms: number; auto: number } | null
  flyers: number | null
}

function readCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
    return Number(value)
  return 0
}

async function fetchRegistrations(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  eventId: string,
): Promise<RegistrationRow[]> {
  try {
    const response = await directusFetch<{ data: RegistrationRow[] }>(
      event,
      '/items/event_registrations',
      {
        accessToken: serverToken,
        query: {
          filter: { event: { _eq: eventId } },
          fields: 'id,registration_status,age_group,team,person,branch',
          limit: -1,
        },
      },
    )
    return response.data ?? []
  } catch {
    return []
  }
}

async function fetchTeams(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  eventId: string,
  registrations: RegistrationRow[],
): Promise<{ teams: DashboardTeam[]; unassigned: number } | null> {
  try {
    const teamsResponse = await directusFetch<{ data: TeamRow[] }>(
      event,
      '/items/event_teams',
      {
        accessToken: serverToken,
        query: {
          filter: { event: { _eq: eventId } },
          fields: 'id,name,color_name,color_hex',
          limit: -1,
        },
      },
    )
    const counts = new Map<string, number>()
    let unassigned = 0
    for (const row of registrations) {
      if (row.team) counts.set(String(row.team), (counts.get(String(row.team)) ?? 0) + 1)
      else unassigned += 1
    }
    return {
      teams: (teamsResponse.data ?? []).map((team) => ({
        id: String(team.id),
        name: String(team.name ?? 'Team'),
        color_name: team.color_name ?? null,
        color_hex: team.color_hex ?? null,
        assigned: counts.get(String(team.id)) ?? 0,
      })),
      unassigned,
    }
  } catch {
    return null
  }
}

async function fetchGenderMap(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  registrations: RegistrationRow[],
): Promise<Map<string, string>> {
  const personIds = new Set<string>()
  for (const row of registrations) {
    if (row.person) personIds.add(String(row.person))
  }
  const byId = new Map<string, string>()
  if (personIds.size === 0) return byId
  try {
    const people = await directusFetch<{
      data: Array<{ id: string; gender: string | null }>
    }>(event, '/items/people', {
      accessToken: serverToken,
      query: { filter: { id: { _in: [...personIds] } }, fields: 'id,gender', limit: -1 },
    })
    for (const person of people.data ?? []) {
      byId.set(String(person.id), String(person.gender ?? '').toLowerCase())
    }
  } catch {
    // Sex stays unspecified for unlinked/unreadable rows (fail-soft).
  }
  return byId
}

async function fetchGenders(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  registrations: RegistrationRow[],
): Promise<EventDashboard['genders']> {
  const byId = await fetchGenderMap(event, serverToken, registrations)
  const genders: EventDashboard['genders'] = {
    male: 0,
    female: 0,
    unspecified: 0,
    unknown: 0,
  }
  for (const row of registrations) {
    if (!row.person) {
      genders.unknown += 1
      continue
    }
    const gender = byId.get(String(row.person)) ?? ''
    if (gender === 'male') genders.male += 1
    else if (gender === 'female') genders.female += 1
    else genders.unspecified += 1
  }
  return genders
}

/**
 * Registration cross-tab by branch x age type x sex (board Dec 2026).
 * Sex comes from the linked people record (the same join fetchGenders
 * uses); registrations without a linked record count as unspecified
 * inside their age segment, never dropped.
 */
async function fetchByBranch(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  registrations: RegistrationRow[],
): Promise<BranchRegistrationRow[] | null> {
  try {
    const genderById = await fetchGenderMap(event, serverToken, registrations)
    const branchInfo = new Map<string, { name: string; zoneId: string | null }>()
    try {
      const branches = await directusFetch<{
        data: Array<{ id: string; name: string; zone?: string | null }>
      }>(event, '/items/branches', {
        accessToken: serverToken,
        query: { fields: 'id,name,zone', limit: -1 },
      })
      for (const branch of branches.data ?? []) {
        branchInfo.set(String(branch.id), {
          name: String(branch.name ?? 'Unknown branch'),
          zoneId: branch.zone ? String(branch.zone) : null,
        })
      }
    } catch {
      // Branch ids still group correctly; names fall back to the id label.
    }
    const zoneNames = new Map<string, string>()
    try {
      const zones = await directusFetch<{
        data: Array<{ id: string; name: string }>
      }>(event, '/items/zones', {
        accessToken: serverToken,
        query: { fields: 'id,name', limit: -1 },
      })
      for (const zone of zones.data ?? [])
        zoneNames.set(String(zone.id), String(zone.name ?? 'Zone'))
    } catch {
      // Zone names fall back to a clear label below.
    }
    const rows = new Map<string, BranchRegistrationRow>()
    const rowFor = (branchId: string | null): BranchRegistrationRow => {
      const key = branchId ?? ''
      let row = rows.get(key)
      if (!row) {
        const info = branchId ? branchInfo.get(branchId) : undefined
        const zoneId = info?.zoneId ?? null
        row = {
          branchId,
          branchName: branchId ? (info?.name ?? 'Unknown branch') : 'No branch',
          zoneId,
          zoneName: branchId
            ? zoneId
              ? (zoneNames.get(zoneId) ?? 'Unknown zone')
              : 'Unassigned zone'
            : 'No branch',
          teens: emptySegment(),
          youth: emptySegment(),
          adult: emptySegment(),
          children: emptySegment(),
          na: emptySegment(),
          total: 0,
          attended: {
            teens: emptySegment(),
            youth: emptySegment(),
            adult: emptySegment(),
            children: emptySegment(),
            na: emptySegment(),
            total: 0,
          },
        }
        rows.set(key, row)
      }
      return row
    }
    for (const reg of registrations) {
      const row = rowFor(reg.branch ? String(reg.branch) : null)
      const bucket = ageBucket(reg.age_group)
      const segment = row[bucket]
      const gender = reg.person ? (genderById.get(String(reg.person)) ?? '') : ''
      if (gender === 'male') segment.male += 1
      else if (gender === 'female') segment.female += 1
      else segment.unspecified += 1
      segment.total += 1
      row.total += 1
      if (String(reg.registration_status ?? '') === 'attended') {
        const attendedSegment = row.attended[bucket]
        if (gender === 'male') attendedSegment.male += 1
        else if (gender === 'female') attendedSegment.female += 1
        else attendedSegment.unspecified += 1
        attendedSegment.total += 1
        row.attended.total += 1
      }
    }
    return [...rows.values()].sort(
      (a, b) => b.total - a.total || a.branchName.localeCompare(b.branchName),
    )
  } catch {
    return null
  }
}

async function fetchComms(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  eventId: string,
): Promise<EventDashboard['comms']> {
  try {
    const headers = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/communications',
      {
        accessToken: serverToken,
        query: { filter: { event: { _eq: eventId } }, fields: 'id', limit: -1 },
      },
    )
    const ids = (headers.data ?? []).map((row) => String(row.id))
    if (ids.length === 0) return { total: 0, byChannel: {}, byStatus: {} }
    const recipients = await directusFetch<{
      data: Array<{ channel: string; status: string }>
    }>(event, '/items/communication_recipients', {
      accessToken: serverToken,
      query: {
        filter: { communication: { _in: ids } },
        fields: 'channel,status',
        limit: -1,
      },
    })
    const byChannel: Record<string, number> = {}
    const byStatus: Record<string, number> = {}
    for (const row of recipients.data ?? []) {
      const channel = String(row.channel ?? 'unknown')
      const status = String(row.status ?? 'unknown')
      byChannel[channel] = (byChannel[channel] ?? 0) + 1
      byStatus[status] = (byStatus[status] ?? 0) + 1
    }
    return { total: recipients.data?.length ?? 0, byChannel, byStatus }
  } catch {
    return null
  }
}

async function fetchInvites(
  event: Parameters<typeof directusFetch>[0],
  scope: Awaited<ReturnType<typeof getPortalScope>>,
  serverToken: string,
  eventId: string,
): Promise<{ invites: EventDashboard['invites']; flyers: EventDashboard['flyers'] }> {
  if (!inviteCapabilities(scope.role).read) return { invites: null, flyers: null }
  try {
    const grouped = await directusFetch<{
      data: Array<{ channel_choice?: unknown; count?: unknown }>
    }>(event, '/items/event_invites', {
      accessToken: serverToken,
      query: {
        aggregate: { count: '*' },
        groupBy: ['channel_choice'],
        filter: mergeFilters({ event: { _eq: eventId } }, scopeFilter(scope)),
      },
    })
    let total = 0
    let whatsapp = 0
    let sms = 0
    let auto = 0
    for (const row of grouped.data ?? []) {
      const count = readCount(row.count)
      const channel = String(row.channel_choice ?? 'auto')
      total += count
      if (channel === 'whatsapp') whatsapp += count
      else if (channel === 'sms') sms += count
      else auto += count
    }
    const flyerRows = await directusFetch<{ data: Array<{ count?: unknown }> }>(
      event,
      '/items/event_flyer_generations',
      {
        accessToken: serverToken,
        query: { aggregate: { count: '*' }, filter: { event: { _eq: eventId } } },
      },
    )
    const flyers = (flyerRows.data ?? []).reduce(
      (sum, row) => sum + readCount(row.count),
      0,
    )
    return { invites: { total, whatsapp, sms, auto }, flyers }
  } catch {
    return { invites: null, flyers: null }
  }
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'read')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const found = await findScopedItem<{ id: string }>(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  }).catch(() => null)
  if (!found) throw createError({ statusCode: 404, statusMessage: 'Event not found' })

  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The dashboard store is not configured',
    })
  }

  const registrations = await fetchRegistrations(event, serverToken, found.id)
  const byStatus: Record<string, number> = {}
  const ageGroups: Record<string, number> = {}
  for (const row of registrations) {
    const status = String(row.registration_status ?? 'unknown')
    byStatus[status] = (byStatus[status] ?? 0) + 1
    const age = String(row.age_group ?? 'unknown') || 'unknown'
    ageGroups[age] = (ageGroups[age] ?? 0) + 1
  }

  const [teamResult, genders, comms, accommodation, invites, byBranch] =
    await Promise.all([
      fetchTeams(event, serverToken, found.id, registrations),
      fetchGenders(event, serverToken, registrations),
      fetchComms(event, serverToken, found.id),
      (async () => {
        try {
          const payload = await loadAccommodation(event, scope, found.id)
          return {
            enabled: true,
            rooms: payload.rooms.map((room) => ({
              id: String(room.id),
              name: String(room.name ?? 'Room'),
              capacity: Number(room.capacity ?? 0),
              allocated: Number(room.allocated_count ?? 0),
              checked_in: Number(room.checked_in_count ?? 0),
            })),
            capacity: payload.summary.capacity,
            allocated: payload.summary.allocated,
            unallocated: payload.summary.unallocated,
          }
        } catch {
          return {
            enabled: false,
            rooms: null,
            capacity: null,
            allocated: null,
            unallocated: null,
          }
        }
      })(),
      fetchInvites(event, scope, serverToken, found.id),
      fetchByBranch(event, serverToken, registrations),
    ])

  return {
    data: {
      teams: teamResult?.teams ?? null,
      unassigned: teamResult?.unassigned ?? null,
      accommodation,
      comms,
      registrations: {
        total: registrations.length,
        byStatus,
        attended: byStatus.attended ?? 0,
      },
      ageGroups,
      genders,
      byBranch,
      invites: invites.invites,
      flyers: invites.flyers,
    } satisfies EventDashboard,
  }
})
