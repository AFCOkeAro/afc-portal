/**
 * Weekly attendance sheets (board Dec 2026): one sheet per branch Sunday
 * carrying every service's counts on the existing attendance_sessions +
 * attendance_counts grain, plus Wednesday Bible Study and special-program
 * sheets. Access is either a staff session (attendance create grant) or
 * a standing branch PIN cookie — ushers never mint a weekly code again.
 */
import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'
import type { H3Event } from 'h3'
import { deleteCookie, getCookie, setCookie } from 'h3'
import { directusFetch } from './directus'
import { can, getPortalScope, type PortalScope } from './portal'

export const ATTENDANCE_PIN_COOKIE = 'afc_branch_attendance'

export interface WeeklyServiceDef {
  key: string
  label: string
  sessionType: string
  sessionName: string
}

export const WEEKLY_SERVICES: WeeklyServiceDef[] = [
  {
    key: 'prayer_room',
    label: 'Prayer Room',
    sessionType: 'prayer_room',
    sessionName: 'Prayer Room',
  },
  {
    key: 'sunday_school',
    label: 'Adult Sunday School',
    sessionType: 'sunday_school',
    sessionName: 'Adult Sunday School',
  },
  {
    key: 'elementary',
    label: 'Elementary Sunday School',
    sessionType: 'elementary',
    sessionName: 'Elementary Sunday School',
  },
  {
    key: 'devotional_children',
    label: 'Elementary Service',
    sessionType: 'devotional',
    sessionName: 'Elementary Service',
  },
  {
    key: 'devotional_adults',
    label: 'Adults Devotional Service',
    sessionType: 'devotional',
    sessionName: 'Adults Devotional Service',
  },
  {
    key: 'afternoon_sunday_school',
    label: 'Afternoon Sunday School',
    sessionType: 'afternoon_sunday_school',
    sessionName: 'Afternoon Sunday School',
  },
  {
    key: 'youth',
    label: 'Young People Service',
    sessionType: 'youth_service',
    sessionName: 'Young People Service',
  },
  {
    key: 'revival',
    label: 'Evening Revival and Evangelistic Service',
    sessionType: 'revival_service',
    sessionName: 'Evening Revival and Evangelistic Service',
  },
]

/** Conference centre record (board Dec 2026): Prayer every first Saturday,
 *  AVS and Conference — male/female totals only, separate from the
 *  branch Sunday sheet and the Teacher's Conference kiosk. */
export const CONFERENCE_CENTRE_SERVICES: WeeklyServiceDef[] = [
  {
    key: 'conf_prayer',
    label: 'Prayer (First Saturday)',
    sessionType: 'conference_centre',
    sessionName: 'Prayer — First Saturday',
  },
  {
    key: 'conf_avs',
    label: 'AVS',
    sessionType: 'conference_centre',
    sessionName: 'AVS',
  },
  {
    key: 'conf_conference',
    label: 'Conference',
    sessionType: 'conference_centre',
    sessionName: 'Conference',
  },
]

export type WeeklyAccess =
  | { via: 'staff'; scope: PortalScope; token: string; userId: string | null }
  | {
      via: 'pin'
      pinKind: 'branch' | 'zone'
      /** Branch the PIN may RECORD for (its own, or the chosen home branch). */
      branchId: string
      /** Zone the PIN belongs to (zone PINs only): view spans the zone. */
      zoneId: string | null
      token: string
    }

function serverToken(event: H3Event): string {
  return String(useRuntimeConfig(event).directusServerToken ?? '')
}

function pinSecret(event: H3Event): string {
  return String(useRuntimeConfig(event).sessionSecret ?? '')
}

export function hashAttendancePin(pin: string): string {
  const salt = randomBytes(16)
  const hash = scryptSync(pin, salt, 64)
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`
}

export function verifyAttendancePin(
  pin: string,
  stored: string | null | undefined,
): boolean {
  if (!stored) return false
  const [scheme, saltHex, hashHex] = stored.split(':')
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false
  const expected = Buffer.from(hashHex, 'hex')
  const actual = scryptSync(pin, Buffer.from(saltHex, 'hex'), expected.length)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function signPinPayload(event: H3Event, payload: string): string {
  const exp = Date.now() + 30 * 24 * 3600_000
  const full = `${payload}.${exp}`
  const signature = createHmac('sha256', pinSecret(event)).update(full).digest('hex')
  return `${full}.${signature}`
}

export function signBranchCookie(event: H3Event, branchId: string): string {
  return signPinPayload(event, `b:${branchId}`)
}

export function signZoneCookie(
  event: H3Event,
  zoneId: string,
  recordBranchId: string,
): string {
  return signPinPayload(event, `z:${zoneId}:${recordBranchId}`)
}

export interface PinCookieClaims {
  pinKind: 'branch' | 'zone'
  branchId: string
  zoneId: string | null
}

export function verifyBranchCookie(
  event: H3Event,
  value: string | undefined,
): PinCookieClaims | null {
  if (!value) return null
  const parts = value.split('.')
  if (parts.length !== 3) return null
  const [payload, expText, signature] = parts as [string, string, string]
  const exp = Number(expText)
  if (!Number.isFinite(exp) || exp < Date.now()) return null
  const expected = createHmac('sha256', pinSecret(event))
    .update(`${payload}.${expText}`)
    .digest('hex')
  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  const bits = payload.split(':')
  if (bits[0] === 'b' && bits[1]) {
    return { pinKind: 'branch', branchId: bits[1], zoneId: null }
  }
  if (bits[0] === 'z' && bits[1] && bits[2]) {
    return { pinKind: 'zone', branchId: bits[2], zoneId: bits[1] }
  }
  return null
}

function setPinCookie(event: H3Event, value: string): void {
  setCookie(event, ATTENDANCE_PIN_COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 3600,
    secure: process.env.NODE_ENV === 'production',
  })
}

export function setBranchCookie(event: H3Event, branchId: string): void {
  setPinCookie(event, signBranchCookie(event, branchId))
}

export function setZoneCookie(
  event: H3Event,
  zoneId: string,
  recordBranchId: string,
): void {
  setPinCookie(event, signZoneCookie(event, zoneId, recordBranchId))
}

/** One-time shareable code (admin generates, ushers reuse it weekly). */
export function generateAttendancePin(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // skylos: ignore[SKY-S101] human-readable code alphabet, not a secret
  const bytes = randomBytes(6)
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('')
}

export function clearBranchCookie(event: H3Event): void {
  deleteCookie(event, ATTENDANCE_PIN_COOKIE, { path: '/' })
}

/**
 * Resolve weekly-sheet access: signed-in staff with an attendance-create
 * grant first, then a branch PIN cookie. Null = neither (the page shows
 * the PIN gate).
 */
function isPositionalPastorLeader(scope: PortalScope): boolean {
  const roles = scope.positionalAccess?.ministryRoles ?? []
  return roles.some(
    (role) =>
      role === 'branch_pastor' || role === 'zone_pastor' || role === 'area_overseer',
  )
}

export async function resolveWeeklyAccess(event: H3Event): Promise<WeeklyAccess | null> {
  try {
    const scope = await getPortalScope(event)
    const canRecordByRole =
      can(scope, 'attendance_sessions', 'create') ||
      can(scope, 'attendance_sheets', 'create') ||
      can(scope, 'attendance_sheets', 'update')
    if (canRecordByRole || isPositionalPastorLeader(scope)) {
      return {
        via: 'staff',
        scope,
        token: scope.token,
        userId: scope.session.user.id,
      }
    }
  } catch {
    // No staff session (or unscoped): fall through to the PIN cookie.
  }
  const claims = verifyBranchCookie(event, getCookie(event, ATTENDANCE_PIN_COOKIE))
  if (claims) {
    return {
      via: 'pin',
      pinKind: claims.pinKind,
      branchId: claims.branchId,
      zoneId: claims.zoneId,
      token: serverToken(event),
    }
  }
  return null
}

export function assertWeeklyBranchAccess(
  access: WeeklyAccess,
  branchId: string,
  mode: 'edit' | 'view' = 'edit',
): void {
  if (access.via === 'pin') {
    if (access.branchId === branchId) return
    if (access.pinKind === 'zone' && mode === 'view') return
    throw createError({
      statusCode: 403,
      statusMessage:
        access.pinKind === 'zone'
          ? 'A zone code records only for its own branch — coordinated branches are view-only'
          : 'This PIN is for a different branch',
      data: { code: 'branch_mismatch' },
    })
  }
  if (!access.scope.isArea && !access.scope.branchIds.includes(branchId)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
}

export async function weeklyFetch<T>(
  event: H3Event,
  token: string,
  path: string,
  options: { method?: string; query?: Record<string, unknown>; body?: unknown } = {},
): Promise<T> {
  return directusFetch<T>(event, path, {
    method: (options.method ?? 'GET') as 'GET',
    accessToken: token,
    query: options.query,
    body: options.body,
  })
}

export interface WeeklyCountRow {
  category: string
  label: string | null
  male: number | null
  female: number | null
  total: number | null
}

/** Row total: sex split wins; a hand-entered total stands only alone. */
export function weeklyRowTotal(row: {
  male: number | null
  female: number | null
  total: number | null
}): number | null {
  if (row.male != null || row.female != null) {
    return (row.male ?? 0) + (row.female ?? 0)
  }
  return row.total ?? null
}

/**
 * Legacy headcount sync for a session from its sheet rows:
 * men/women = Adults split, children = Children row total (or its split
 * sum), total = everything. Sunday School rows are classes — men/women
 * are column sums when every row has a split, else null (total stands).
 */
export function legacyHeadcounts(
  serviceKey: string,
  rows: WeeklyCountRow[],
): {
  headcount_total: number
  headcount_men: number | null
  headcount_women: number | null
  headcount_children: number | null
} {
  const byCategory = (prefix: string) =>
    rows.filter(
      (r) =>
        r.category === prefix ||
        r.category.startsWith(`${prefix}|`) ||
        r.category.startsWith(`${prefix}:`),
    )
  const sumField = (list: WeeklyCountRow[], field: 'male' | 'female' | 'total') =>
    list.reduce((sum, r) => sum + (r[field] ?? 0), 0)
  const total = rows.reduce((sum, r) => sum + (weeklyRowTotal(r) ?? 0), 0)

  if (serviceKey === 'sunday_school') {
    const classRows = rows.filter((r) => r.category.startsWith('class:'))
    const adultRows = byCategory('adults')
    const childrenRows = byCategory('children')
    if (classRows.length === 0 && (adultRows.length > 0 || childrenRows.length > 0)) {
      const adultsSplit =
        adultRows.length > 0 && adultRows.every((r) => r.male != null && r.female != null)
      const childrenTotal = childrenRows.reduce(
        (sum, r) => sum + (weeklyRowTotal(r) ?? 0),
        0,
      )
      return {
        headcount_total: total,
        headcount_men: adultsSplit ? sumField(adultRows, 'male') : null,
        headcount_women: adultsSplit ? sumField(adultRows, 'female') : null,
        headcount_children:
          childrenRows.length > 0 ? (childrenTotal > 0 ? childrenTotal : 0) : null,
      }
    }
    const allSplit = rows.every((r) => r.male != null && r.female != null)
    return {
      headcount_total: total,
      headcount_men: allSplit ? sumField(rows, 'male') : null,
      headcount_women: allSplit ? sumField(rows, 'female') : null,
      headcount_children:
        sumField(classRows, 'total') > 0 ? sumField(classRows, 'total') : null,
    }
  }
  if (serviceKey.startsWith('conf_')) {
    return {
      headcount_total: total,
      headcount_men: rows.some((r) => r.male != null) ? sumField(rows, 'male') : null,
      headcount_women: rows.some((r) => r.female != null)
        ? sumField(rows, 'female')
        : null,
      headcount_children: null,
    }
  }
  if (serviceKey === 'prayer_room') {
    const hasSplit = rows.some((r) => r.male != null || r.female != null)
    return {
      headcount_total: total,
      headcount_men: hasSplit ? sumField(rows, 'male') : null,
      headcount_women: hasSplit ? sumField(rows, 'female') : null,
      headcount_children: null,
    }
  }
  if (serviceKey === 'youth') {
    const youth = byCategory('youth')
    const adults = byCategory('adults')
    const children = byCategory('children')
    const menRows = [...youth, ...adults]
    return {
      headcount_total: total,
      headcount_men: menRows.some((r) => r.male != null)
        ? sumField(menRows, 'male')
        : null,
      headcount_women: menRows.some((r) => r.female != null)
        ? sumField(menRows, 'female')
        : null,
      headcount_children: children.length
        ? children.reduce((sum, r) => sum + (weeklyRowTotal(r) ?? 0), 0)
        : null,
    }
  }
  if (serviceKey === 'bible_study' || serviceKey === 'special') {
    const adults = byCategory('adults')
    const children = byCategory('children')
    const teachers = byCategory('teachers')
    void teachers
    return {
      headcount_total: total,
      headcount_men: adults.some((r) => r.male != null) ? sumField(adults, 'male') : null,
      headcount_women: adults.some((r) => r.female != null)
        ? sumField(adults, 'female')
        : null,
      headcount_children: children.length
        ? children.reduce((sum, r) => sum + (weeklyRowTotal(r) ?? 0), 0)
        : null,
    }
  }
  const adults = byCategory('adults')
  const children = byCategory('children')
  const elementaryClassRows =
    serviceKey === 'elementary' ? rows.filter((r) => r.category.startsWith('class:')) : []
  const childRows = [...children, ...elementaryClassRows]
  const teachers = byCategory('teachers')
  void teachers
  return {
    headcount_total: total,
    headcount_men: adults.some((r) => r.male != null) ? sumField(adults, 'male') : null,
    headcount_women: adults.some((r) => r.female != null)
      ? sumField(adults, 'female')
      : null,
    headcount_children: childRows.length
      ? childRows.reduce((sum, r) => sum + (weeklyRowTotal(r) ?? 0), 0)
      : null,
  }
}

export function hashPinForLog(pin: string): string {
  return createHash('sha256').update(pin).digest('hex').slice(0, 8)
}

/**
 * View-scope check for zone PINs: the branch must belong to the PIN's
 * zone. Staff/branch PINs use the sync assert above.
 */
export async function assertWeeklyViewAccess(
  event: H3Event,
  access: WeeklyAccess,
  branchId: string,
): Promise<void> {
  if (access.via === 'pin' && access.pinKind === 'zone' && access.branchId !== branchId) {
    const row = await weeklyFetch<{ data: { zone: string | null } }>(
      event,
      access.token,
      `/items/branches/${branchId}`,
      { query: { fields: 'zone' } },
    ).catch(() => null)
    if (!row?.data?.zone || String(row.data.zone) !== access.zoneId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside this zone code',
        data: { code: 'branch_out_of_scope' },
      })
    }
    return
  }
  assertWeeklyBranchAccess(access, branchId, 'view')
}
