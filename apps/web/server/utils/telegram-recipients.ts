import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import type { TelegramConfig } from './telegram'
import { parseChatIds } from './telegram'

export interface TelegramReportRecipient {
  chatId: string
  name: string
  scopeLabel: string
  branchIds: string[] | null
  source: 'profile' | 'env' | 'user'
  personId: string | null
  userId: string | null
  /** Youth-filtered report (option 2) instead of the full branch report. */
  youthOnly: boolean
  reportMode: 'staff' | 'full' | 'youth_only' | 'none'
  /** Report delivery allowed; mini app still works when false. */
  reportEligible: boolean
}

interface PersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  telegram_chat_id: string | null
  telegram_report_mode?: string | null
  branch: string | null
}

interface UserRow {
  id: string
  email: string | null
  first_name: string | null
  last_name: string | null
  telegram_chat_id: string | null
  person: string | null
  member_person: string | null
  staff_role: string | null
  staff_roles: unknown
  telegram_report_mode?: string | null
  status: string | null
}

interface BranchRow {
  id: string
  name: string
  zone: string | null
  area: string | null
  pastor: string | null
}

interface ZoneRow {
  id: string
  name: string
  leader: string | null
  area: string | null
}

interface AreaRow {
  id: string
  name: string
  overseer: string | null
}

interface OfficerRow {
  person: string
  role: string | null
  scope_level: string
  area: string | null
  zone: string | null
  branch: string | null
  status: string | null
}

function personDisplay(row: PersonRow): string {
  return [row.first_name, row.last_name].filter(Boolean).join(' ').trim() || 'Pastor'
}

function normalizeReportMode(value: unknown): 'staff' | 'full' | 'youth_only' | 'none' {
  const mode = String(value ?? '').trim()
  if (mode === 'full' || mode === 'youth_only' || mode === 'none') return mode
  return 'staff'
}

function userHasStaffRole(row: UserRow | undefined): boolean {
  if (!row) return false
  const roles = [
    String(row.staff_role ?? ''),
    ...(Array.isArray(row.staff_roles) ? row.staff_roles.map(String) : []),
  ]
    .map((role) => role.trim())
    .filter(Boolean)
  return roles.some((role) => role !== 'none' && role !== 'member')
}

/**
 * Resolve every Telegram recipient and the branch scope their profile covers.
 *
 * Priority: area youth officer / area overseer → zone youth officer / zone
 * leader → branch youth officer / branch pastor → the person's home branch.
 * A profile chat id is scoped to that branch / zone / area; env chat ids keep
 * the legacy church-wide report. Duplicate chat ids keep the profile scope.
 */
export async function loadTelegramRecipients(
  event: H3Event,
  token: string,
  config: TelegramConfig,
): Promise<TelegramReportRecipient[]> {
  const recipients: TelegramReportRecipient[] = []
  if (token) {
    const [people, users, branches, zones, areas, officers] = await Promise.all([
      directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: {
            _and: [{ status: { _eq: 'active' } }, { telegram_chat_id: { _nnull: true } }],
          },
          fields: 'id,first_name,last_name,telegram_chat_id,telegram_report_mode,branch',
          limit: -1,
        },
      }).catch(() => ({ data: [] as PersonRow[] })),
      directusFetch<{ data: UserRow[] }>(event, '/users', {
        accessToken: token,
        query: {
          fields:
            'id,email,first_name,last_name,telegram_chat_id,telegram_report_mode,person,member_person,staff_role,staff_roles,status',
          limit: -1,
        },
      }).catch(() => ({ data: [] as UserRow[] })),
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
      directusFetch<{ data: OfficerRow[] }>(event, '/items/youth_officers', {
        accessToken: token,
        query: {
          filter: { status: { _eq: 'active' } },
          fields: 'person,role,scope_level,area,zone,branch,status',
          limit: -1,
        },
      }).catch(() => ({ data: [] as OfficerRow[] })),
    ])
    const usersByPerson = new Map<string, UserRow>()
    for (const user of users.data ?? []) {
      for (const personId of [user.person, user.member_person]) {
        if (personId && !usersByPerson.has(String(personId))) {
          usersByPerson.set(String(personId), user)
        }
      }
    }
    const branchesById = new Map(branches.data.map((b) => [String(b.id), b]))
    const branchIdsForArea = (areaId: string) =>
      branches.data.filter((b) => b.area === areaId).map((b) => String(b.id))
    const branchIdsForZone = (zoneId: string) =>
      branches.data.filter((b) => b.zone === zoneId).map((b) => String(b.id))
    const used = new Set<string>()
    for (const person of people.data) {
      const chatId = String(person.telegram_chat_id ?? '').trim()
      if (!/^-?\d{6,20}$/.test(chatId) || used.has(chatId)) continue
      const personId = String(person.id)
      const reportMode = normalizeReportMode(person.telegram_report_mode)
      const reportEligible =
        reportMode === 'full' ||
        reportMode === 'youth_only' ||
        (reportMode === 'staff' && userHasStaffRole(usersByPerson.get(personId)))
      const youthOnly = reportMode === 'youth_only'
      const youthScopeBranch = youthOnly && person.branch ? String(person.branch) : null
      const name = personDisplay(person)
      const personOfficers = officers.data.filter((row) => row.person === personId)
      const areaOfficer = personOfficers.find(
        (row) => row.scope_level === 'area' && row.area,
      )
      const zoneOfficer = personOfficers.find(
        (row) => row.scope_level === 'zone' && row.zone,
      )
      const branchOfficer = personOfficers.find(
        (row) => row.scope_level === 'branch' && row.branch,
      )
      const overseenArea = areas.data.find((row) => row.overseer === personId)
      const ledZone = zones.data.find((row) => row.leader === personId)
      const pastoredBranch = branches.data.find((row) => row.pastor === personId)
      // Church leadership pointers define ministry scope first (Area Overseer
      // > Zonal Pastor > Branch Pastor). A branch pastor who also helps as a
      // zone/area youth officer must not inherit the whole area's church data.
      if (overseenArea?.id) {
        const areaId = String(overseenArea.id)
        const areaName = areas.data.find((row) => row.id === areaId)?.name ?? 'Area'
        recipients.push({
          chatId,
          name,
          scopeLabel: `${areaName} (Area)`,
          // youth_only never widens to an area: use the home branch, or no
          // branch scope when the officer has no home branch.
          branchIds: youthScopeBranch
            ? [youthScopeBranch]
            : youthOnly
              ? []
              : branchIdsForArea(areaId),
          source: 'profile',
          personId,
          userId: null,
          youthOnly,
          reportMode,
          reportEligible,
        })
        used.add(chatId)
        continue
      }
      if (ledZone?.id) {
        const zoneId = String(ledZone.id)
        const zoneName = zones.data.find((row) => row.id === zoneId)?.name ?? 'Zone'
        recipients.push({
          chatId,
          name,
          scopeLabel: `${zoneName} (Zone)`,
          branchIds: youthScopeBranch
            ? [youthScopeBranch]
            : youthOnly
              ? []
              : branchIdsForZone(zoneId),
          source: 'profile',
          personId,
          userId: null,
          youthOnly,
          reportMode,
          reportEligible,
        })
        used.add(chatId)
        continue
      }
      if (pastoredBranch?.id) {
        const branchId = String(pastoredBranch.id)
        const branchName = branchesById.get(branchId)?.name ?? 'Branch'
        recipients.push({
          chatId,
          name,
          scopeLabel: `${branchName} (Branch)`,
          branchIds: youthScopeBranch ? [youthScopeBranch] : [branchId],
          source: 'profile',
          personId,
          userId: null,
          youthOnly,
          reportMode,
          reportEligible,
        })
        used.add(chatId)
        continue
      }
      if (areaOfficer?.area) {
        const areaId = String(areaOfficer.area)
        const areaName = areas.data.find((row) => row.id === areaId)?.name ?? 'Area'
        recipients.push({
          chatId,
          name,
          scopeLabel: `${areaName} (Area)`,
          branchIds: youthScopeBranch
            ? [youthScopeBranch]
            : youthOnly
              ? []
              : branchIdsForArea(areaId),
          source: 'profile',
          personId,
          userId: null,
          youthOnly,
          reportMode,
          reportEligible,
        })
        used.add(chatId)
        continue
      }
      if (zoneOfficer?.zone) {
        const zoneId = String(zoneOfficer.zone)
        const zoneName = zones.data.find((row) => row.id === zoneId)?.name ?? 'Zone'
        recipients.push({
          chatId,
          name,
          scopeLabel: `${zoneName} (Zone)`,
          branchIds: youthScopeBranch ? [youthScopeBranch] : branchIdsForZone(zoneId),
          source: 'profile',
          personId,
          userId: null,
          youthOnly,
          reportMode,
          reportEligible,
        })
        used.add(chatId)
        continue
      }
      const branchId = String(branchOfficer?.branch ?? person.branch ?? '')
      if (branchId) {
        const branchName = branchesById.get(branchId)?.name ?? 'Branch'
        recipients.push({
          chatId,
          name,
          scopeLabel: `${branchName} (Branch)`,
          branchIds: youthScopeBranch ? [youthScopeBranch] : [branchId],
          source: 'profile',
          personId,
          userId: null,
          youthOnly,
          reportMode,
          reportEligible,
        })
        used.add(chatId)
      }
    }
    for (const user of users.data ?? []) {
      const chatId = String(user.telegram_chat_id ?? '').trim()
      if (!/^-?\d{6,20}$/.test(chatId) || used.has(chatId)) continue
      // Accounts with a person link are resolved from the people list above.
      if (user.person || user.member_person) continue
      if (user.status && !['active', 'published'].includes(String(user.status))) continue
      const reportMode = normalizeReportMode(user.telegram_report_mode)
      const reportEligible =
        reportMode === 'full' ||
        reportMode === 'youth_only' ||
        (reportMode === 'staff' && userHasStaffRole(user))
      const youthOnly = reportMode === 'youth_only'
      const name =
        [user.first_name, user.last_name].filter(Boolean).join(' ').trim() ||
        String(user.email ?? '') ||
        'Staff'
      const roles = [
        String(user.staff_role ?? ''),
        ...(Array.isArray(user.staff_roles) ? user.staff_roles.map(String) : []),
      ]
        .map((role) => role.trim())
        .filter(Boolean)
      const isAdmin = roles.includes('super_admin') || roles.includes('admin')
      recipients.push({
        chatId,
        name,
        scopeLabel: isAdmin ? 'All branches' : 'Staff account (no branch linked)',
        branchIds: isAdmin ? null : [],
        source: 'user',
        personId: null,
        userId: String(user.id),
        youthOnly,
        reportMode,
        reportEligible,
      })
      used.add(chatId)
    }
  }
  const envIds = [
    ...new Set([
      ...parseChatIds(config.pastorChatIds.join(',')),
      ...parseChatIds(config.chatId),
    ]),
  ]
  for (const chatId of envIds) {
    if (recipients.some((r) => r.chatId === chatId)) continue
    recipients.push({
      chatId,
      name: 'Church-wide',
      scopeLabel: 'All branches',
      branchIds: null,
      source: 'env',
      personId: null,
      userId: null,
      youthOnly: false,
      reportMode: 'full',
      reportEligible: true,
    })
  }
  return recipients
}
