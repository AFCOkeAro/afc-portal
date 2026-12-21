import type { H3Event } from 'h3'
import {
  isMemberOnlyStaffRoles,
  resolvePrayerRoomTimes,
  userStaffRoles,
  type Grant,
  type StaffRole,
} from '@afc/shared'
import { directusFetch } from './directus'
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
  /** Branch/zone/area progress profile in Telegram. */
  canViewProfile: boolean
  canViewAttendanceOverview: boolean
  canViewEventsOverview: boolean
  canViewReportsOverview: boolean
  profileUnit: MiniProfileUnit | null
  profileUnits: MiniProfileUnit[]
  /** Linked person is the branch pastor / zone leader / area overseer. */
  isPastorLeader: boolean
  /** Branch/zone/area pastor-leader or class-create grant. */
  canCreateSundaySchoolClass: boolean
  /** Pastor leader or staff class/people update grant for class enrolment. */
  canEnrolSundaySchool: boolean
  /** Bible Study Centre / conference centre details visibility. */
  canViewBscs: boolean
  canViewConferenceCentres: boolean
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
  // chat + a writable `registration` collaborator area grants badge scanning
  // for those events even when the portal account has staff_role 'none'.
  const organiserIdentityIds = new Set<string>()
  if (recipient.personId) organiserIdentityIds.add(String(recipient.personId))
  if (userRow?.id) organiserIdentityIds.add(String(userRow.id))
  if (userRow?.person) organiserIdentityIds.add(String(userRow.person))
  if (userRow?.member_person) organiserIdentityIds.add(String(userRow.member_person))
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
    const eventIds = new Set<string>()
    for (const row of collaboratorRows.data ?? []) {
      if (!row.event) continue
      const areas = Array.isArray(row.areas) ? row.areas.map(String) : []
      const readOnly = Array.isArray(row.read_only_areas)
        ? row.read_only_areas.map(String)
        : []
      if (areas.includes('registration') && !readOnly.includes('registration')) {
        eventIds.add(String(row.event))
      }
    }
    organiserRegistrationEventIds.push(...eventIds)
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
  }
  const canSubmitYouthReport =
    can(scope, 'youth_profiles', 'create') || can(scope, 'youth_profiles', 'update')
  const canSubmitAttendance =
    can(scope, 'attendance_sessions', 'create') ||
    can(scope, 'attendance_sheets', 'create') ||
    can(scope, 'attendance_sheets', 'update')
  const canSubmitQuarterlyReport =
    canSection(scope, 'office') &&
    (can(scope, 'events', 'create') ||
      can(scope, 'events', 'update') ||
      canSubmitYouthReport)
  const canSubmitFeedback =
    Boolean(recipient.personId || recipient.userId) &&
    canSection(scope, 'events') &&
    can(scope, 'event_feedback', 'create')
  const isPastorLeader = Boolean(
    recipient.personId &&
    (branchRows.data.some((row) => String(row.pastor ?? '') === recipient.personId) ||
      zoneRows.data.some((row) => String(row.leader ?? '') === recipient.personId) ||
      areaRows.data.some((row) => String(row.overseer ?? '') === recipient.personId)),
  )
  const canSubmitSundaySchool =
    isPastorLeader ||
    (can(scope, 'sunday_school_registers', 'read') &&
      can(scope, 'sunday_school_registers', 'create') &&
      can(scope, 'sunday_school_attendance', 'read') &&
      can(scope, 'sunday_school_attendance', 'create') &&
      can(scope, 'sunday_school_attendance', 'update') &&
      can(scope, 'sunday_school_enrolments', 'read') &&
      can(scope, 'sunday_school_classes', 'read') &&
      can(scope, 'people', 'read'))
  const canCreateSundaySchoolClass =
    can(scope, 'sunday_school_classes', 'create') || isPastorLeader
  const canEnrolSundaySchool =
    isPastorLeader ||
    (can(scope, 'sunday_school_classes', 'update') &&
      can(scope, 'people', 'update') &&
      can(scope, 'sunday_school_enrolments', 'create'))
  const canViewBscs = can(scope, 'bible_study_centres', 'read') || isPastorLeader
  const canViewConferenceCentres =
    can(scope, 'conference_centres', 'read') || isPastorLeader
  const canViewCoverage = can(scope, 'youth_officers', 'read')
  const canManageNewcomers = can(scope, 'visitors', 'read')
  const canCreateNewcomer = can(scope, 'visitors', 'create')
  const canLogNewcomerFollowUp =
    can(scope, 'visitor_follow_ups', 'create') && can(scope, 'visitors', 'update')
  const canAdvanceNewcomerJourney =
    can(scope, 'visitor_journey_transitions', 'create') &&
    can(scope, 'visitors', 'update')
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
    isPastorLeader ||
    (!memberOnlyAccount &&
      (can(scope, 'people', 'read') ||
        can(scope, 'branches', 'read') ||
        can(scope, 'attendance_sessions', 'read') ||
        can(scope, 'attendance_sheets', 'read')))
  const canAccessProfile = canViewProfile && hasProfileGrant
  const canViewAttendanceOverview = canSubmitAttendance || canAccessProfile
  const canViewEventsOverview = can(scope, 'events', 'read')
  const canViewReportsOverview = can(scope, 'youth_profiles', 'read')
  const roleLabel =
    organiserRegistrationEventIds.length > 0 &&
    roles.every((entry) => String(entry) === 'none')
      ? 'event organiser'
      : roles.length > 0
        ? roles.join(', ')
        : 'none'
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
    canViewProfile: canAccessProfile,
    canViewAttendanceOverview,
    canViewEventsOverview,
    canViewReportsOverview,
    profileUnit,
    profileUnits,
    isPastorLeader,
    canCreateSundaySchoolClass,
    canEnrolSundaySchool,
    canViewBscs,
    canViewConferenceCentres,
  }
}

export function miniBranchInScope(access: TelegramMiniAccess, branchId: string): boolean {
  if (access.allBranches) return true
  return access.scope.branchIds.includes(branchId)
}
