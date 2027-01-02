import type { H3Event } from 'h3'
import {
  STAFF_ROLES,
  isMemberOnlyStaffRoles,
  resolvePrayerRoomTimes,
  userStaffRoles,
  type Grant,
  type StaffRole,
} from '@afc/shared'
import { directusFetch } from './directus'
import { isCollaboratorArea } from './event-access'
import { resolvePositionalAccess } from './position-modules'
import {
  canonicalPortalRoles,
  customGrantsForRole,
  overridesForRole,
  type RoleOverride,
} from './custom-grants'
import { can, canIgnoringSections, canSection, type PortalScope } from './portal'
import { telegramConfigFromRuntime } from './telegram'
import { loadTelegramRecipients } from './telegram-recipients'
import { telegramBotServerToken, verifyTelegramInitData } from './telegram-bot'
import { loadAttendeeEvents, type AttendeeEventSummary } from './event-attendee'
import {
  exceptionsAsOverrides,
  loadUserPermissionExceptions,
} from './permission-exceptions'

export interface TelegramMiniVerified {
  chatId: string
  user: {
    id: string
    first_name?: string
    last_name?: string
    username?: string
  }
}

/** Verify the signed Telegram WebApp initData for a mini-app write route. */
export function verifyTelegramMiniRequest(event: H3Event): TelegramMiniVerified {
  const config = useRuntimeConfig(event)
  const cfg = telegramConfigFromRuntime(config)
  if (!cfg.token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Telegram is not configured',
      data: { code: 'telegram_not_configured' },
    })
  }
  const primary = String(getHeader(event, 'x-telegram-init-data') ?? '')
  const candidates: string[] = []
  if (primary) candidates.push(primary)
  const candidatesRaw = String(getHeader(event, 'x-telegram-init-data-candidates') ?? '')
  if (candidatesRaw) {
    try {
      const decoded = Buffer.from(candidatesRaw, 'base64url').toString('utf8')
      const parsed = JSON.parse(decoded) as unknown
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item && !candidates.includes(item)) {
            candidates.push(item.slice(0, 8192))
          }
        }
      }
    } catch {
      // Ignore malformed candidate header.
    }
  }
  let verified = verifyTelegramInitData(cfg.token, primary)
  if (!verified.ok || !verified.user) {
    for (const candidate of candidates.slice(0, 6)) {
      if (candidate === primary) continue
      const attempt = verifyTelegramInitData(cfg.token, candidate)
      if (attempt.ok && attempt.user) {
        verified = attempt
        break
      }
    }
  }
  if (!verified.ok || !verified.user) {
    throw createError({
      statusCode: 401,
      statusMessage: verified.error ?? 'Open this mini app from Telegram',
      data: { code: 'invalid_telegram_init_data', reason: verified.error },
    })
  }
  return { chatId: verified.user.id, user: verified.user }
}

export interface MiniProfileUnit {
  kind: 'area' | 'zone' | 'branch'
  id: string
  name: string
  code: string | null
  label: string
}

export type TelegramLeaderLevel = 'branch' | 'zone' | 'area'

export interface TelegramOrganiserEvent {
  id: string
  title: string
  startAt: string | null
  endAt: string | null
  status: string | null
  location: string | null
  branchName: string | null
  /** Collaborator areas the linked person may open on this event. */
  areas: string[]
  /** Subset of areas that are view-only for this person. */
  readOnlyAreas: string[]
}

export interface TelegramMiniAccess {
  recipient: {
    chatId: string
    name: string
    scopeLabel: string
    branchIds: string[] | null
    personId: string | null
    userId: string | null
  }
  userId: string | null
  personId: string | null
  roles: string[]
  roleLabel: string
  scope: PortalScope
  allBranches: boolean
  branches: Array<{
    id: string
    name: string
    prayerRoomTimes?: [string, string]
  }>
  canSubmitAttendance: boolean
  canSubmitYouthReport: boolean
  canSubmitQuarterlyReport: boolean
  canSubmitAvsWeekly: boolean
  canSubmitFeedback: boolean
  canSubmitSundaySchool: boolean
  canViewCoverage: boolean
  canManageNewcomers: boolean
  canCreateNewcomer: boolean
  canLogNewcomerFollowUp: boolean
  canAdvanceNewcomerJourney: boolean
  /** Badge scanner check-in in Telegram (registration update + event read). */
  canScanBadges: boolean
  /** Directus staff-role path to the badge scanner. */
  staffScanBadges: boolean
  /** Events where this person is a writable event-organiser collaborator. */
  organiserRegistrationEventIds: string[]
  /** Every event this person organises, with their granted areas. */
  organiserEvents: TelegramOrganiserEvent[]
  /** Branch/zone/area progress profile in Telegram. */
  canViewProfile: boolean
  canViewAttendanceOverview: boolean
  canViewEventsOverview: boolean
  canViewReportsOverview: boolean
  profileUnit: MiniProfileUnit | null
  profileUnits: MiniProfileUnit[]
  /** Linked person is the branch pastor / zone leader / area overseer. */
  isPastorLeader: boolean
  /** Active youth-officer appointment (branch/zone/area). */
  isYouthOfficer: boolean
  /** Configured Youth module keys for this person's youth role(s). */
  youthModuleKeys: string[]
  /** Active department/group assignments with role-selected modules. */
  departmentAssignments: Array<{
    id: string
    name: string
    kind: 'department' | 'group'
    role: string
    roleLabel: string
    modules: string[]
  }>
  /** Published/closed events the linked person is registered to attend. */
  attendeeEvents: AttendeeEventSummary[]
  /** Positional leadership level derived from branch.pastor / zone.leader / area.overseer. */
  leaderLevel: TelegramLeaderLevel | null
  leaderLabel: string | null
  /** Branch/zone/area pastor-leader or class-create grant. */
  canCreateSundaySchoolClass: boolean
  /** Pastor leader or staff class/people update grant for class enrolment. */
  canEnrolSundaySchool: boolean
  /** Bible Study Centre / conference centre details visibility. */
  canViewBscs: boolean
  canViewConferenceCentres: boolean
  /** Leave management and escalation in Telegram. */
  canViewLeave: boolean
  canApproveLeave: boolean
  /** Pastor read-only view of departments/groups in their branch scope. */
  canViewBranchDepartments: boolean
  /** Pastor leader who can manage the church management team. */
  canManageManagementTeam: boolean
  /** Linked member with a branch scope who can capture missing coordinates. */
  canSetCoordinates: boolean
}

interface BranchRow {
  id: string
  name: string
  zone: string | null
  area: string | null
  status?: string | null
  pastor?: string | null
  prayer_room_time_1?: string | null
  prayer_room_time_2?: string | null
}

interface MiniUserRow {
  id: string
  email?: string | null
  first_name?: string | null
  last_name?: string | null
  staff_role?: string | null
  staff_roles?: string[] | null
  person?: string | null
  member_person?: string | null
}

/** Resolve the portal scope/permissions of the person linked to a Telegram chat. */
export async function resolveTelegramMiniAccess(
  event: H3Event,
  chatId: string,
): Promise<TelegramMiniAccess | null> {
  const token = await telegramBotServerToken(event)
  if (!token) return null
  const recipients = await loadTelegramRecipients(event, token, {
    token: '',
    pastorChatIds: [],
    chatId: '',
  }).catch(() => [])
  const recipient = recipients.find((row) => row.chatId === chatId)
  if (!recipient) return null

  let userRow: MiniUserRow | null = null
  if (recipient.userId) {
    userRow = await directusFetch<{ data: MiniUserRow | null }>(
      event,
      `/users/${recipient.userId}`,
      {
        accessToken: token,
        query: {
          fields:
            'id,email,first_name,last_name,staff_role,staff_roles,person,member_person',
        },
      },
    )
      .then((res) => res.data)
      .catch(() => null)
  } else if (recipient.personId) {
    const users = await directusFetch<{ data: MiniUserRow[] }>(event, '/users', {
      accessToken: token,
      query: {
        filter: {
          _or: [
            { person: { _eq: recipient.personId } },
            { member_person: { _eq: recipient.personId } },
          ],
        },
        fields:
          'id,email,first_name,last_name,staff_role,staff_roles,person,member_person',
        limit: 1,
      },
    }).catch(() => ({ data: [] as MiniUserRow[] }))
    userRow = users.data?.[0] ?? null
  }
  const rawRoles = userRow
    ? userStaffRoles({
        staffRole: userRow.staff_role ?? 'none',
        staffRoles: userRow.staff_roles ?? undefined,
      })
    : (['none'] as StaffRole[])
  const roles = canonicalPortalRoles(rawRoles.map(String))
  const role = (roles[0] ?? 'none') as StaffRole
  const memberOnlyAccount = isMemberOnlyStaffRoles(roles.map(String))

  // Event organisers are people, not Directus staff roles. A linked Telegram
  // chat + collaborator rows grant the organiser workspace for the assigned
  // areas (details/schedule/speakers/resources/budget/registration) and badge
  // scanning when `registration` is writable — without any staff role.
  const organiserIdentityIds = new Set<string>()
  if (recipient.personId) organiserIdentityIds.add(String(recipient.personId))
  if (userRow?.id) organiserIdentityIds.add(String(userRow.id))
  if (userRow?.person) organiserIdentityIds.add(String(userRow.person))
  if (userRow?.member_person) organiserIdentityIds.add(String(userRow.member_person))
  const collaboratorAreas = new Map<
    string,
    { areas: Set<string>; readOnly: Set<string> }
  >()
  const organiserRegistrationEventIds: string[] = []
  if (organiserIdentityIds.size > 0) {
    const collaboratorRows = await directusFetch<{
      data: Array<{
        event?: string | null
        areas?: unknown
        read_only_areas?: unknown
      }>
    }>(event, '/items/event_collaborators', {
      accessToken: token,
      query: {
        filter: { person: { _in: [...organiserIdentityIds] } },
        fields: 'event,areas,read_only_areas',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        event?: string | null
        areas?: unknown
        read_only_areas?: unknown
      }>,
    }))
    const writableRegistrationEventIds = new Set<string>()
    for (const row of collaboratorRows.data ?? []) {
      if (!row.event) continue
      const key = String(row.event)
      const areas = Array.isArray(row.areas) ? row.areas.map(String) : []
      const readOnly = Array.isArray(row.read_only_areas)
        ? row.read_only_areas.map(String)
        : []
      const current = collaboratorAreas.get(key) ?? {
        areas: new Set<string>(),
        readOnly: new Set<string>(),
      }
      for (const area of areas) {
        if (isCollaboratorArea(area)) current.areas.add(area)
      }
      for (const area of readOnly) {
        if (isCollaboratorArea(area)) current.readOnly.add(area)
      }
      collaboratorAreas.set(key, current)
      if (areas.includes('registration') && !readOnly.includes('registration')) {
        writableRegistrationEventIds.add(key)
      }
    }
    for (const eventId of writableRegistrationEventIds) {
      const assignment = collaboratorAreas.get(eventId)
      if (
        assignment?.areas.has('registration') &&
        !assignment.readOnly.has('registration')
      ) {
        organiserRegistrationEventIds.push(eventId)
      }
    }
  }

  const customGrants: Grant[] = []
  const overrides: RoleOverride[] = []
  for (const entry of roles) {
    customGrants.push(
      ...(await customGrantsForRole(event, String(entry)).catch(() => [])),
    )
    overrides.push(...(await overridesForRole(event, String(entry)).catch(() => [])))
  }

  const allBranches = recipient.branchIds === null
  const branchRows = await directusFetch<{ data: BranchRow[] }>(
    event,
    '/items/branches',
    {
      accessToken: token,
      query: {
        filter: { status: { _eq: 'active' } },
        fields: 'id,name,zone,area,status,pastor,prayer_room_time_1,prayer_room_time_2',
        sort: 'name',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as BranchRow[] }))
  const branchIds = allBranches
    ? branchRows.data.map((row) => String(row.id))
    : (recipient.branchIds ?? [])
  const branches = branchRows.data
    .filter((row) => allBranches || branchIds.includes(String(row.id)))
    .map((row) => ({
      id: String(row.id),
      name: String(row.name ?? 'Branch'),
      prayerRoomTimes: resolvePrayerRoomTimes(
        row.prayer_room_time_1,
        row.prayer_room_time_2,
      ),
    }))
  // Active youth officers gain read-only organiser sections for events in
  // their branch/zone/area (same areas as the web organiser workspace) and
  // positional access to the Youth modules. Explicit organiser rows win.
  const positionalAccess = recipient.personId
    ? await resolvePositionalAccess(event, token, recipient.personId).catch(() => null)
    : null
  if (positionalAccess?.grants.length) customGrants.push(...positionalAccess.grants)
  const exceptionUserId = userRow?.id ?? recipient.userId ?? null
  if (exceptionUserId) {
    const exceptionRows = await loadUserPermissionExceptions(
      event,
      String(exceptionUserId),
      {
        token,
      },
    ).catch(() => [])
    if (exceptionRows.length > 0) overrides.push(...exceptionsAsOverrides(exceptionRows))
  }
  let isYouthOfficer = Boolean(
    positionalAccess?.youthRoles.length || positionalAccess?.youthAreaLeader,
  )
  if (recipient.personId) {
    const youthOfficerRes = await directusFetch<{
      data: Array<{
        scope_level?: string | null
        area?: string | null
        zone?: string | null
        branch?: string | null
        is_zone_officer?: boolean | null
      }>
    }>(event, '/items/youth_officers', {
      accessToken: token,
      query: {
        filter: {
          person: { _eq: recipient.personId },
          status: { _neq: 'inactive' },
        },
        fields: 'scope_level,area,zone,branch,is_zone_officer',
        limit: 20,
      },
    }).catch(() => ({
      data: [] as Array<{
        scope_level?: string | null
        area?: string | null
        zone?: string | null
        branch?: string | null
        is_zone_officer?: boolean | null
      }>,
    }))
    const officerRows = youthOfficerRes.data ?? []
    isYouthOfficer = officerRows.length > 0 || isYouthOfficer
    const youthBranchIds = new Set<string>()
    let youthIncludeUnassigned = false
    for (const officer of officerRows) {
      const level = String(officer.scope_level ?? '')
      if (level === 'branch' && officer.branch) {
        youthBranchIds.add(String(officer.branch))
        if (officer.is_zone_officer && officer.zone) {
          for (const branch of branchRows.data) {
            if (String(branch.zone ?? '') === String(officer.zone)) {
              youthBranchIds.add(String(branch.id))
            }
          }
        }
      } else if (level === 'zone' && officer.zone) {
        for (const branch of branchRows.data) {
          if (String(branch.zone ?? '') === String(officer.zone)) {
            youthBranchIds.add(String(branch.id))
          }
        }
      } else if (level === 'area' && officer.area) {
        youthIncludeUnassigned = true
        for (const branch of branchRows.data) {
          if (String(branch.area ?? '') === String(officer.area)) {
            youthBranchIds.add(String(branch.id))
          }
        }
      }
    }
    if (youthBranchIds.size > 0 || youthIncludeUnassigned) {
      const youthEventFilter = youthIncludeUnassigned
        ? {
            _or: [{ branch: { _in: [...youthBranchIds] } }, { branch: { _null: true } }],
          }
        : { branch: { _in: [...youthBranchIds] } }
      const youthEventRes = await directusFetch<{
        data: Array<{ id: string }>
      }>(event, '/items/events', {
        accessToken: token,
        query: { filter: youthEventFilter, fields: 'id', limit: -1 },
      }).catch(() => ({ data: [] as Array<{ id: string }> }))
      const officerAreas = [
        'details',
        'schedule',
        'speakers',
        'resources',
        'registration',
      ]
      for (const row of youthEventRes.data ?? []) {
        const key = String(row.id)
        if (collaboratorAreas.has(key)) continue
        collaboratorAreas.set(key, {
          areas: new Set<string>(officerAreas),
          readOnly: new Set<string>(officerAreas),
        })
      }
    }
  }

  const organiserEvents: TelegramOrganiserEvent[] = []
  if (collaboratorAreas.size > 0) {
    const organiserEventIds = [...collaboratorAreas.keys()]
    const organiserEventRows = await directusFetch<{
      data: Array<{
        id: string
        title?: string | null
        start_at?: string | null
        end_at?: string | null
        status?: string | null
        location?: string | null
        branch?: string | null
      }>
    }>(event, '/items/events', {
      accessToken: token,
      query: {
        filter: { id: { _in: organiserEventIds } },
        fields: 'id,title,start_at,end_at,status,location,branch',
        sort: 'start_at',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        title?: string | null
        start_at?: string | null
        end_at?: string | null
        status?: string | null
        location?: string | null
        branch?: string | null
      }>,
    }))
    const branchNamesById = new Map(
      branchRows.data.map((row) => [String(row.id), String(row.name ?? '')]),
    )
    for (const row of organiserEventRows.data ?? []) {
      const assignment = collaboratorAreas.get(String(row.id))
      if (!assignment || assignment.areas.size === 0) continue
      organiserEvents.push({
        id: String(row.id),
        title: String(row.title ?? 'Event'),
        startAt: row.start_at ? String(row.start_at) : null,
        endAt: row.end_at ? String(row.end_at) : null,
        status: row.status ? String(row.status) : null,
        location: row.location ? String(row.location) : null,
        branchName: row.branch ? (branchNamesById.get(String(row.branch)) ?? null) : null,
        areas: [...assignment.areas],
        readOnlyAreas: [...assignment.readOnly].filter((area) =>
          assignment.areas.has(area),
        ),
      })
    }
    organiserEvents.sort((a, b) =>
      String(a.startAt ?? '').localeCompare(String(b.startAt ?? '')),
    )
  }
  const zoneIds = [
    ...new Set(
      branchRows.data
        .filter((row) => branchIds.includes(String(row.id)))
        .map((row) => (row.zone ? String(row.zone) : ''))
        .filter(Boolean),
    ),
  ]
  const isArea =
    roles.includes('area_admin') ||
    roles.includes('super_admin') ||
    /\(Area\)$/.test(recipient.scopeLabel)
  let areaId = isArea
    ? (branchRows.data.find((row) => branchIds.includes(String(row.id)))?.area ?? null)
    : null

  // ---- Branch / Zone / Area progress profile target + switch options ----
  const [areaRows, zoneRows] = await Promise.all([
    directusFetch<{
      data: Array<{
        id: string
        name: string
        code?: string | null
        overseer?: string | null
      }>
    }>(event, '/items/areas', {
      accessToken: token,
      query: { fields: 'id,name,code,overseer', limit: -1 },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        name: string
        code?: string | null
        overseer?: string | null
      }>,
    })),
    directusFetch<{
      data: Array<{
        id: string
        name: string
        code?: string | null
        area?: string | null
        leader?: string | null
      }>
    }>(event, '/items/zones', {
      accessToken: token,
      query: { fields: 'id,name,code,area,leader', limit: -1 },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        name: string
        code?: string | null
        area?: string | null
        leader?: string | null
      }>,
    })),
  ])
  const scopedBranchRows = branchRows.data.filter(
    (row) => allBranches || branchIds.includes(String(row.id)),
  )
  const scopedZoneIds = new Set(
    scopedBranchRows.map((row) => (row.zone ? String(row.zone) : '')).filter(Boolean),
  )
  const scopedAreaId = areaId ?? scopedBranchRows.find((row) => row.area)?.area ?? null
  if (!areaId && scopedAreaId) areaId = String(scopedAreaId)
  const labelMatch = /^(.*?)\s+\((Area|Zone|Branch)\)\s*$/.exec(recipient.scopeLabel)
  const scopeName = labelMatch?.[1]?.trim() ?? ''
  const scopeKind = labelMatch?.[2]?.toLowerCase()
  let profileUnit: MiniProfileUnit | null = null
  if (scopeKind === 'area') {
    const area =
      areaRows.data.find((row) => String(row.name) === scopeName) ??
      areaRows.data.find((row) => String(row.id) === String(areaId ?? ''))
    if (area) {
      profileUnit = {
        kind: 'area',
        id: String(area.id),
        name: String(area.name),
        code: area.code ? String(area.code) : null,
        label: `${String(area.name)} (Area)`,
      }
      areaId = String(area.id)
    }
  } else if (scopeKind === 'zone') {
    const zone =
      zoneRows.data.find(
        (row) =>
          String(row.name) === scopeName &&
          (scopedZoneIds.size === 0 || scopedZoneIds.has(String(row.id))),
      ) ??
      zoneRows.data.find((row) => scopedZoneIds.has(String(row.id))) ??
      zoneRows.data.find((row) => String(row.name) === scopeName)
    if (zone) {
      profileUnit = {
        kind: 'zone',
        id: String(zone.id),
        name: String(zone.name),
        code: zone.code ? String(zone.code) : null,
        label: `${String(zone.name)} (Zone)`,
      }
    }
  } else if (scopeKind === 'branch') {
    const branch =
      scopedBranchRows.find((row) => String(row.name) === scopeName) ??
      scopedBranchRows[0]
    if (branch) {
      profileUnit = {
        kind: 'branch',
        id: String(branch.id),
        name: String(branch.name),
        code: null,
        label: `${String(branch.name)} (Branch)`,
      }
    }
  }
  const profileUnits: MiniProfileUnit[] = []
  if (profileUnit?.kind === 'area') {
    profileUnits.push(profileUnit)
    for (const zone of zoneRows.data) {
      if (String(zone.area ?? '') !== profileUnit.id) continue
      profileUnits.push({
        kind: 'zone',
        id: String(zone.id),
        name: String(zone.name),
        code: zone.code ? String(zone.code) : null,
        label: `Zone · ${String(zone.name)}`,
      })
    }
    for (const branch of scopedBranchRows) {
      profileUnits.push({
        kind: 'branch',
        id: String(branch.id),
        name: String(branch.name),
        code: null,
        label: `Branch · ${String(branch.name)}`,
      })
    }
  } else if (profileUnit?.kind === 'zone') {
    profileUnits.push(profileUnit)
    for (const branch of scopedBranchRows) {
      if (String(branch.zone ?? '') !== profileUnit.id) continue
      profileUnits.push({
        kind: 'branch',
        id: String(branch.id),
        name: String(branch.name),
        code: null,
        label: `Branch · ${String(branch.name)}`,
      })
    }
  } else if (profileUnit?.kind === 'branch') {
    profileUnits.push(profileUnit)
  }
  const sessionUser = {
    id: userRow?.id ?? '00000000-0000-0000-0000-000000000000',
    email: userRow?.email ?? '',
    firstName: userRow?.first_name ?? null,
    staffRole: role,
    staffRoles: roles as StaffRole[],
    branchId: branchIds[0] ?? null,
    branchIds,
    departmentIds: [] as string[],
    personId: recipient.personId,
    areaId,
    zoneId: null,
    zoneIds,
  }
  const scope: PortalScope = {
    session: {
      user: sessionUser,
      issuedAt: new Date(0).toISOString(),
      expiresAt: new Date(0).toISOString(),
    },
    role,
    roles: roles as StaffRole[],
    isArea,
    branchIds,
    areaId,
    zoneIds,
    hiddenFields: {},
    token,
    customGrants,
    overrides,
    positionalAccess,
    positionalOnly: roles.every(
      (entry) => String(entry) === 'none' || String(entry) === 'member',
    ),
  }
  // Positional leadership access (board Dec 2026): branch pastors, zonal
  // pastors and area overseers are recognised from the hierarchy pointers, so
  // they get their scoped Telegram ministry modules without an Admin role.
  const leadsArea = Boolean(
    recipient.personId &&
    areaRows.data.some((row) => String(row.overseer ?? '') === recipient.personId),
  )
  const leadsZone = Boolean(
    recipient.personId &&
    zoneRows.data.some((row) => String(row.leader ?? '') === recipient.personId),
  )
  const leadsBranch = Boolean(
    recipient.personId &&
    branchRows.data.some((row) => String(row.pastor ?? '') === recipient.personId),
  )
  const leaderLevel: TelegramLeaderLevel | null = leadsArea
    ? 'area'
    : leadsZone
      ? 'zone'
      : leadsBranch
        ? 'branch'
        : null
  const isPastorLeader = leaderLevel !== null
  const isPastorAny = isPastorLeader || Boolean(positionalAccess?.isPastor)
  const leaderLabel =
    leaderLevel === 'area'
      ? 'Area overseer'
      : leaderLevel === 'zone'
        ? 'Zonal pastor'
        : leaderLevel === 'branch'
          ? 'Branch pastor'
          : null
  // When an administrator assigns an explicit custom staff role (for
  // example read-only module roles to a pastor), those grants are the
  // authority. Positional-leader fallbacks below must not re-open write
  // actions the custom role deliberately withheld.
  const builtInOrMemberRoles = new Set<string>([...STAFF_ROLES, 'member'])
  const hasExplicitCustomRole = roles.some(
    (entry) => !builtInOrMemberRoles.has(String(entry)),
  )
  const positionalPastorFallback = isPastorLeader && !hasExplicitCustomRole
  const leaderUsher = positionalPastorFallback && canSection(scope, 'usher')
  const leaderOffice = positionalPastorFallback && canSection(scope, 'office')
  // Branch/zonal positional leaders do not see Youth modules; active youth
  // officers and area overseers do (unless the Youth section is revoked).
  const leaderYouth =
    !hasExplicitCustomRole &&
    canSection(scope, 'youth') &&
    leaderLevel !== 'branch' &&
    (isYouthOfficer || leaderLevel === 'area')
  const leaderEvents = positionalPastorFallback && canSection(scope, 'events')
  const canSubmitYouthReport =
    leaderYouth ||
    can(scope, 'youth_profiles', 'create') ||
    can(scope, 'youth_profiles', 'update')
  const canSubmitAttendance =
    leaderUsher ||
    can(scope, 'attendance_sessions', 'create') ||
    can(scope, 'attendance_sheets', 'create') ||
    can(scope, 'attendance_sheets', 'update')
  const canSubmitQuarterlyReport =
    canSection(scope, 'office') &&
    (leaderOffice || can(scope, 'events', 'create') || can(scope, 'events', 'update'))
  const canSubmitAvsWeekly = true
  const canSubmitFeedback =
    Boolean(recipient.personId || recipient.userId) &&
    canSection(scope, 'events') &&
    can(scope, 'event_feedback', 'create')
  const canSubmitSundaySchool =
    positionalPastorFallback ||
    (can(scope, 'sunday_school_registers', 'read') &&
      can(scope, 'sunday_school_registers', 'create') &&
      can(scope, 'sunday_school_attendance', 'read') &&
      can(scope, 'sunday_school_attendance', 'create') &&
      can(scope, 'sunday_school_attendance', 'update') &&
      can(scope, 'sunday_school_enrolments', 'read') &&
      can(scope, 'sunday_school_classes', 'read') &&
      can(scope, 'people', 'read'))
  const canCreateSundaySchoolClass =
    can(scope, 'sunday_school_classes', 'create') || positionalPastorFallback
  const canEnrolSundaySchool =
    positionalPastorFallback ||
    (can(scope, 'sunday_school_classes', 'update') &&
      can(scope, 'people', 'update') &&
      can(scope, 'sunday_school_enrolments', 'create'))
  const canViewBscs =
    can(scope, 'bible_study_centres', 'read') || positionalPastorFallback
  const canViewConferenceCentres =
    can(scope, 'conference_centres', 'read') || positionalPastorFallback
  const staffLikeAccount = roles.some(
    (entry) => String(entry) !== 'none' && String(entry) !== 'member',
  )
  const canViewLeave =
    isPastorAny || staffLikeAccount || can(scope, 'leave_requests', 'read')
  const canApproveLeave =
    isPastorAny ||
    staffLikeAccount ||
    can(scope, 'leave_requests', 'update') ||
    can(scope, 'leave_requests', 'create')
  const staffDepartmentAdmin = roles.some((entry) =>
    ['super_admin', 'area_admin', 'zone_admin', 'branch_admin'].includes(String(entry)),
  )
  const canViewBranchDepartments = isPastorAny && !staffDepartmentAdmin
  const canManageManagementTeam = isPastorLeader && Boolean(profileUnit)
  const canSetCoordinates = Boolean(
    (recipient.personId || recipient.userId) && branches.length > 0,
  )
  const canViewCoverage = leaderYouth || can(scope, 'youth_officers', 'read')
  const canManageNewcomers = leaderUsher || can(scope, 'visitors', 'read')
  const canCreateNewcomer = leaderUsher || can(scope, 'visitors', 'create')
  const canLogNewcomerFollowUp =
    leaderUsher ||
    (can(scope, 'visitor_follow_ups', 'create') && can(scope, 'visitors', 'update'))
  const canAdvanceNewcomerJourney =
    leaderUsher ||
    (can(scope, 'visitor_journey_transitions', 'create') &&
      can(scope, 'visitors', 'update'))
  // Badge scanning needs the registration-update grant plus the desk's raw
  // events-read prerequisite; hiding the Events menu group must not silently
  // disable the Registration Desk's scanner. Event organisers with writable
  // registration access can scan their assigned events without a staff role.
  const staffScanBadges =
    can(scope, 'event_registrations', 'update') &&
    canIgnoringSections(scope, 'events', 'read')
  const canScanBadges = staffScanBadges || organiserRegistrationEventIds.length > 0
  const canViewProfile =
    canSection(scope, 'profile') && Boolean(profileUnit && profileUnits.length > 0)
  const hasProfileGrant =
    positionalPastorFallback ||
    (!memberOnlyAccount &&
      (can(scope, 'people', 'read') ||
        can(scope, 'branches', 'read') ||
        can(scope, 'attendance_sessions', 'read') ||
        can(scope, 'attendance_sheets', 'read')))
  const canAccessProfile = canViewProfile && hasProfileGrant
  const canViewAttendanceOverview = canSubmitAttendance || canAccessProfile
  const canViewEventsOverview = leaderEvents || can(scope, 'events', 'read')
  const canViewReportsOverview = leaderYouth || can(scope, 'youth_profiles', 'read')
  const attendeeEvents = recipient.personId
    ? await loadAttendeeEvents(event, token, recipient.personId).catch(() => [])
    : []
  const positionalRoleLabels = positionalAccess
    ? [
        ...positionalAccess.departmentRoleLabels,
        ...positionalAccess.youthRoleLabels,
        ...positionalAccess.outreachRoleLabels,
        ...positionalAccess.treasurerRoleLabels,
        ...positionalAccess.usherRoleLabels,
        ...positionalAccess.ministryRoleLabels,
      ]
    : []
  const roleLabel =
    leaderLabel ??
    (positionalRoleLabels.length > 0
      ? [...new Set(positionalRoleLabels)].join(', ')
      : isYouthOfficer
        ? 'Youth officer'
        : organiserRegistrationEventIds.length > 0 &&
            roles.every((entry) => String(entry) === 'none')
          ? 'event organiser'
          : roles.length > 0
            ? roles.join(', ')
            : 'none')
  return {
    recipient: {
      chatId: recipient.chatId,
      name: recipient.name,
      scopeLabel: recipient.scopeLabel,
      branchIds: recipient.branchIds,
      personId: recipient.personId,
      userId: recipient.userId,
    },
    userId: userRow?.id ?? recipient.userId ?? null,
    personId: recipient.personId,
    roles: roles.map(String),
    roleLabel,
    scope,
    allBranches,
    branches,
    canSubmitAttendance,
    canSubmitYouthReport,
    canSubmitQuarterlyReport,
    canSubmitAvsWeekly,
    canSubmitFeedback,
    canSubmitSundaySchool,
    canViewCoverage,
    canManageNewcomers,
    canCreateNewcomer,
    canLogNewcomerFollowUp,
    canAdvanceNewcomerJourney,
    canScanBadges,
    staffScanBadges,
    organiserRegistrationEventIds,
    organiserEvents,
    canViewProfile: canAccessProfile,
    canViewAttendanceOverview,
    canViewEventsOverview,
    canViewReportsOverview,
    profileUnit,
    profileUnits,
    attendeeEvents,
    isPastorLeader,
    isYouthOfficer,
    youthModuleKeys: positionalAccess?.youthModules ?? [],
    departmentAssignments: positionalAccess?.departments ?? [],
    leaderLevel,
    leaderLabel,
    canCreateSundaySchoolClass,
    canEnrolSundaySchool,
    canViewBscs,
    canViewConferenceCentres,
    canViewLeave,
    canApproveLeave,
    canViewBranchDepartments,
    canManageManagementTeam,
    canSetCoordinates,
  }
}

export function miniBranchInScope(access: TelegramMiniAccess, branchId: string): boolean {
  if (access.allBranches) return true
  return access.scope.branchIds.includes(branchId)
}
