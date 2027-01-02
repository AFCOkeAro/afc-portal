import type {
  BranchSectionWarning,
  DashboardAttendancePoint,
  DashboardCelebrationItem,
  DashboardData,
  DashboardSundaySession,
  EventRow,
  SundaySchoolClassRow,
  VisitorRow,
  WelfareCaseRow,
} from '../../types/portal'
import {
  branchCollectionScope,
  branchNames,
  can,
  countItems,
  eventScopeFilter,
  getPortalScope,
  isHidden,
  listItems,
  mergeFilters,
  requireZoneInScope,
  resolveBranch,
  scopeFilter,
  scopeZoneIds,
} from '../utils/portal'
import {
  celebrationsToCalendarItems,
  type CelebrationRow as FeedCelebrationRow,
} from '../utils/celebration-feed'
import { joinDateOf } from '@afc/shared'
import { collectPeopleSummary } from '../utils/people-summary'
import { canSeeBirthdayAge } from '../utils/people-celebrations'

const EVENT_FIELDS = [
  'id',
  'title',
  'slug',
  'summary',
  'event_type',
  'branch',
  'start_at',
  'end_at',
  'location',
  'address',
  'capacity',
  'waitlist_enabled',
  'registration_open',
  'registration_opens_at',
  'registration_closes_at',
  'fee_amount',
  'currency',
  'requires_guardian_consent',
  'collect_medical',
  'age_min',
  'age_max',
  'visibility',
  'status',
]

const VISITOR_FIELDS = [
  'id',
  'branch',
  'visitor_first_name',
  'visitor_last_name',
  'email',
  'phone',
  'visit_date',
  'event',
  'age_group',
  'invited_by',
  'person',
  'status',
  'follow_up_owner',
  'next_follow_up_date',
  'notes',
]

const WELFARE_FIELDS = [
  'id',
  'case_ref',
  'branch',
  'person',
  'category',
  'priority',
  'status',
  'amount_requested',
  'amount_assisted',
  'assigned_to',
  'opened_at',
  'closed_at',
]

function dateDaysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function dateDaysAhead(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

const SUNDAY_SCHOOL_FIELDS = [
  'id',
  'class_name',
  'branch',
  'zone',
  'teacher',
  'students_count',
  'status',
]

const CELEBRATION_DASH_FIELDS = [
  'id',
  'person',
  'type',
  'event_date',
  'is_recurring',
  'title',
  'branch',
  'zone',
  'status',
]

const BIRTHDAY_PERSON_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'preferred_name',
  'is_minor',
  'branch',
  'date_of_birth',
]

/** Next-30-day occurrence of a month/day pair, or null when outside the window. */
function occurrenceInWindow(
  month: number,
  day: number,
  from: string,
  to: string,
): string | null {
  const fromYear = Number(from.slice(0, 4))
  for (const year of [fromYear, fromYear + 1]) {
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    // Feb 29 in a non-leap year is not a real date: skip it rather than
    // shifting it, so the widget never shows a greeting on the wrong day.
    const check = new Date(`${candidate}T00:00:00Z`)
    if (
      Number.isNaN(check.getTime()) ||
      check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day
    ) {
      continue
    }
    if (candidate >= from && candidate <= to) return candidate
  }
  return null
}

function turningAgeAt(birthIso: string, occurrenceIso: string): number | null {
  const birth = new Date(`${birthIso}T00:00:00Z`)
  const at = new Date(`${occurrenceIso}T00:00:00Z`)
  if (Number.isNaN(birth.getTime()) || Number.isNaN(at.getTime())) return null
  let age = at.getUTCFullYear() - birth.getUTCFullYear()
  const beforeBirthday =
    at.getUTCMonth() < birth.getUTCMonth() ||
    (at.getUTCMonth() === birth.getUTCMonth() && at.getUTCDate() < birth.getUTCDate())
  if (beforeBirthday) age -= 1
  return age >= 0 && age <= 130 ? age : null
}

function monthDayOf(date: string): { month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return null
  return { month: Number(match[2]), day: Number(match[3]) }
}

function personDisplayName(row: Record<string, unknown>): string {
  const preferred =
    typeof row.preferred_name === 'string' ? row.preferred_name.trim() : ''
  const first = typeof row.first_name === 'string' ? row.first_name.trim() : ''
  const last = typeof row.last_name === 'string' ? row.last_name.trim() : ''
  const base = [first, last].filter(Boolean).join(' ')
  if (preferred && base && preferred !== base) return `${preferred} (${base})`
  return preferred || base || 'Unnamed'
}

interface SettledSection<T> {
  value: T
  warning?: BranchSectionWarning
}

// AFC-639a (AFC-564 precedent): one failing section must not 500 the whole
// dashboard. Each aggregation section settles independently: on failure the
// original error is logged server-side, the section falls back to its empty
// value, and a named warning travels in the response (degraded, never
// silent). Core identity/scope resolution (getPortalScope) stays outside:
// a scope that cannot load is still 404/403, never a degraded 200.
async function settleSection<T>(
  section: string,
  work: Promise<T>,
  fallback: T,
): Promise<SettledSection<T>> {
  try {
    return { value: await work }
  } catch (error) {
    console.error('dashboard section failed (' + section + ')', error)
    return { value: fallback, warning: { section, code: section + '_unavailable' } }
  }
}

export default defineEventHandler(async (event): Promise<DashboardData> => {
  const scope = await getPortalScope(event)
  const showBirthdayAge = canSeeBirthdayAge(scope)
  const now = new Date().toISOString()
  // AFC-639a: branch-name resolution degrades like any other section. A
  // denied branches read leaves an empty map (labels fall back to null/ids)
  // with a named warning, never a bare 500.
  const namesResult = await settleSection(
    'branchNames',
    branchNames(event, scope),
    new Map<string, string>(),
  )
  const names = namesResult.value
  const rawQuery = getQuery(event)
  const isoDate = (value: unknown): string | null =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null
  // Celebrations are by nature upcoming: the page time-window describes
  // activity periods, but a birthday list must start today and look forward
  // 30 days (board Dec 2026 — the old window listed January birthdays
  // whenever the page preset was set to year/month-to-date).
  const celebrationFrom = dateDaysAgo(0)
  const celebrationTo = dateDaysAhead(30)
  const filterBranch =
    typeof rawQuery.branch === 'string' && rawQuery.branch !== '' ? rawQuery.branch : null
  const filterZone =
    typeof rawQuery.zone === 'string' && rawQuery.zone !== '' ? rawQuery.zone : null
  const filterArea =
    typeof rawQuery.area === 'string' && rawQuery.area !== '' ? rawQuery.area : null

  // Explicit picks are validated fail-closed: the picker only offers in-scope
  // values, so a foreign id is tampering, not navigation (403, never empty).
  const resolvedBranch = filterBranch ? resolveBranch(scope, filterBranch) : null
  requireZoneInScope(scope, filterZone, await scopeZoneIds(event, scope))
  if (filterArea && !scope.isArea && filterArea !== scope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }
  // people / visitors / welfare carry only a `branch` FK (no zone/area
  // columns), so a zone/area pick must resolve to branch ids first: merging
  // `{ zone: ... }` onto those collections makes Directus reject the query
  // and zeroes the section, which is exactly the reported bug.
  let filterBranchIds: string[] | null = resolvedBranch ? [resolvedBranch] : null
  if (!filterBranchIds && (filterZone || filterArea)) {
    try {
      const scoped = await listItems<{ id: string | number }>(event, scope, 'branches', {
        filter: mergeFilters(
          filterZone ? { zone: { _eq: filterZone } } : undefined,
          filterArea ? { area: { _eq: filterArea } } : undefined,
        ),
        fields: ['id'],
        limit: -1,
      })
      filterBranchIds = scoped.data
        .map((row) => String(row.id))
        .filter((id) => scope.isArea || scope.branchIds.includes(id))
    } catch {
      // Unreadable register: fail-closed empty, never foreign rows.
      filterBranchIds = []
    }
  }
  let effectiveBranchIds = filterBranchIds ?? (scope.isArea ? null : [...scope.branchIds])
  // BSC / conference-centre picks (board Dec 2026): each resolves to its
  // anchor branch and intersects the effective set. Unresolvable or
  // out-of-scope ids resolve to nothing (fail-closed empty).
  const filterBsc =
    typeof rawQuery.bsc === 'string' && rawQuery.bsc !== '' ? rawQuery.bsc : null
  const filterCentre =
    typeof rawQuery.centre === 'string' && rawQuery.centre !== '' ? rawQuery.centre : null
  let pickedBscName: string | null = null
  let pickedCentreName: string | null = null
  if (filterBsc || filterCentre) {
    const picked = new Set<string>()
    try {
      if (filterBsc) {
        const rows = await listItems<{ parent_branch: string | null; name: string }>(
          event,
          scope,
          'bible_study_centres',
          {
            filter: { id: { _eq: filterBsc } },
            fields: ['parent_branch', 'name'],
            limit: 1,
          },
        )
        pickedBscName = rows.data[0]?.name ?? null
        const branchId = rows.data[0]?.parent_branch
        if (branchId) picked.add(String(branchId))
      }
      if (filterCentre) {
        // Centres repeat per branch row (30 rows / 11 centres): resolve the
        // picked id to its NAME, then take every branch row of that centre.
        const named = await listItems<{ name: string }>(
          event,
          scope,
          'conference_centres',
          {
            filter: { id: { _eq: filterCentre } },
            fields: ['name'],
            limit: 1,
          },
        )
        const centreName = named.data[0]?.name
        pickedCentreName = centreName ?? null
        if (centreName) {
          const rows = await listItems<{ branch: string | null }>(
            event,
            scope,
            'conference_centres',
            {
              filter: { name: { _eq: centreName }, status: { _eq: 'active' } },
              fields: ['branch'],
              limit: -1,
            },
          )
          for (const row of rows.data) {
            if (row.branch) picked.add(String(row.branch))
          }
        }
      }
    } catch {
      // unreadable register: fail-closed empty
    }
    effectiveBranchIds = effectiveBranchIds
      ? effectiveBranchIds.filter((id: string) => picked.has(id))
      : [...picked].filter((id: string) => scope.isArea || scope.branchIds.includes(id))
  }
  const branchFilter = effectiveBranchIds
    ? { branch: { _in: effectiveBranchIds } }
    : scopeFilter(scope)
  // BSC picks attribute records to the centre itself (sessions.bsc /
  // people.bsc), never to the parent branch wholesale (board Dec 2026).
  const bscPredicate = filterBsc ? { bsc: { _eq: filterBsc } } : undefined
  const sessionBranchFilter = mergeFilters(
    branchFilter,
    bscPredicate,
    // Church attendance only (board Dec 2026): event-linked sessions and
    // not-held Sunday services never count toward attendance figures.
    { event: { _null: true } },
    { held: { _eq: true } },
    { session_type: { _nin: ['prayer_room', 'bible_study'] } },
  )
  // Period window (board Dec 2026): the page time filter drives attendance.
  // A window landing entirely after the latest recorded session shifts back
  // to end at that session, preserving length (land-on-data convention).
  let windowFrom = isoDate(rawQuery.date_from) ?? dateDaysAgo(29)
  let windowTo = isoDate(rawQuery.date_to) ?? dateDaysAgo(0)
  try {
    const probe = await listItems<{ session_date: string }>(
      event,
      scope,
      'attendance_sessions',
      {
        filter: mergeFilters(
          { headcount_total: { _gt: 0 } },
          effectiveBranchIds ? { branch: { _in: effectiveBranchIds } } : undefined,
          bscPredicate,
        ),
        fields: ['session_date'],
        sort: '-session_date',
        limit: 1,
      },
    )
    const latestDate = probe.data[0]?.session_date
    if (latestDate && latestDate < windowFrom) {
      const lengthMs =
        new Date(`${windowTo}T00:00:00Z`).getTime() -
        new Date(`${windowFrom}T00:00:00Z`).getTime()
      windowTo = latestDate
      windowFrom = new Date(new Date(`${latestDate}T00:00:00Z`).getTime() - lengthMs)
        .toISOString()
        .slice(0, 10)
    }
  } catch {
    // keep the requested window
  }
  const windowLengthMs =
    new Date(`${windowTo}T00:00:00Z`).getTime() -
    new Date(`${windowFrom}T00:00:00Z`).getTime()
  const priorTo = new Date(new Date(`${windowFrom}T00:00:00Z`).getTime() - 86_400_000)
    .toISOString()
    .slice(0, 10)
  const priorFrom = new Date(new Date(`${priorTo}T00:00:00Z`).getTime() - windowLengthMs)
    .toISOString()
    .slice(0, 10)
  // `branches` has no `branch` field (its rows *are* the branches), so it uses
  // the collection-specific predicate: area = all, zone grant = the zone's
  // rows, branch grant = the branch's own row. Using `scopeFilter` here sent a
  // `branch` predicate Directus rejects with 403 for non-area sessions.
  // The request filter narrows it the same way (branches carry zone + area).
  const branchesFilter = mergeFilters(
    branchCollectionScope(scope),
    resolvedBranch ? { id: { _eq: resolvedBranch } } : undefined,
    filterZone ? { zone: { _eq: filterZone } } : undefined,
    filterArea ? { area: { _eq: filterArea } } : undefined,
  )
  // Events may be area-wide (branch null), so the branch pick keeps those
  // visible instead of dropping them; zone/area picks already resolved above.
  const eventFilter = effectiveBranchIds
    ? { _or: [{ branch: { _in: effectiveBranchIds } }, { branch: { _null: true } }] }
    : eventScopeFilter(scope)

  // AFC-577 capability gates. The family side reuses the AFC-576 collector
  // (no duplicated aggregation); the birthday side is staff-only with the
  // same scoping as visitor follow-ups (celebrations read AND visitors
  // read), so a volunteer sees no birthday content at all.
  const canHouseholds = can(scope, 'households', 'read')
  const canSundaySchool = can(scope, 'sunday_school_classes', 'read')
  const canSessions = can(scope, 'attendance_sessions', 'read')
  const celebrationsVisible =
    can(scope, 'celebrations', 'read') && can(scope, 'visitors', 'read')
  // sunday_school_classes.branch is nullable (zonal/area-level classes), so a
  // branch caller sees their own branches' classes plus the null-branch
  // ones -- the same shape as the event/department scope predicates. The
  // Directus policy stays authoritative; this only scopes the query.
  const classBranchIds = effectiveBranchIds ?? (scope.isArea ? null : scope.branchIds)
  const sundayClassFilter = classBranchIds
    ? mergeFilters(
        { status: { _eq: 'active' } },
        {
          _or: [{ branch: { _in: classBranchIds } }, { branch: { _null: true } }],
        },
      )
    : { status: { _eq: 'active' } }

  const [
    peopleResult,
    branchesResult,
    upcomingEventsResult,
    followUpsResult,
    currentSessionsResult,
    priorSessionsResult,
    trendSessionsResult,
    welfareCasesResult,
    peopleSummaryResult,
    sundayClassesResult,
    sundaySessionsResult,
    attendanceByTypeResult,
  ] = await Promise.all([
    settleSection(
      'people',
      countItems(
        event,
        scope,
        'people',
        mergeFilters({ status: { _eq: 'active' } }, branchFilter, bscPredicate),
      ),
      0,
    ),
    settleSection(
      'branches',
      listItems<Record<string, unknown>>(event, scope, 'branches', {
        filter: mergeFilters({ status: { _eq: 'active' } }, branchesFilter),
        fields: ['id', 'name', 'code', 'branch_type', 'status'],
        sort: 'sort,name',
        limit: -1,
      }),
      { data: [], meta: { total: 0, page: 1, limit: -1 } },
    ),
    settleSection(
      'upcomingEvents',
      listItems<EventRow>(event, scope, 'events', {
        filter: mergeFilters(
          { start_at: { _gte: now }, status: { _eq: 'published' } },
          eventFilter,
        ),
        fields: EVENT_FIELDS,
        sort: 'start_at',
        limit: 5,
      }),
      { data: [], meta: { total: 0, page: 1, limit: 5 } },
    ),
    settleSection(
      'followUps',
      listItems<VisitorRow>(event, scope, 'visitors', {
        filter: mergeFilters({ status: { _in: ['new', 'follow_up'] } }, branchFilter),
        fields: VISITOR_FIELDS,
        sort: 'next_follow_up_date,visit_date',
        limit: 5,
      }),
      { data: [], meta: { total: 0, page: 1, limit: 5 } },
    ),
    settleSection(
      'attendanceCurrent',
      listItems<{ headcount_total: number | null }>(event, scope, 'attendance_sessions', {
        filter: mergeFilters(
          {
            session_date: {
              _gte: windowFrom,
              _lte: windowTo,
            },
          },
          sessionBranchFilter,
        ),
        fields: ['headcount_total'],
        limit: -1,
      }),
      { data: [], meta: { total: 0, page: 1, limit: -1 } },
    ),
    settleSection(
      'attendancePrior',
      listItems<{ headcount_total: number | null }>(event, scope, 'attendance_sessions', {
        filter: mergeFilters(
          {
            session_date: {
              _gte: priorFrom,
              _lte: priorTo,
            },
          },
          sessionBranchFilter,
        ),
        fields: ['headcount_total'],
        limit: -1,
      }),
      { data: [], meta: { total: 0, page: 1, limit: -1 } },
    ),
    settleSection(
      'attendanceTrend',
      // Weekly buckets over the last two years: the imported Sunday history
      // (2024-2025) lives far outside the old 84-day/16-session window, which
      // drew an empty trend. One unbounded read of 3 narrow fields; bucketed
      // in code so the chart stays readable.
      (async () => {
        const rows: Array<{
          session_date: string
          headcount_total: number | null
          branch: string | null
        }> = []
        let page = 1
        for (;;) {
          const result = await listItems<{
            session_date: string
            headcount_total: number | null
            branch: string | null
          }>(event, scope, 'attendance_sessions', {
            filter: mergeFilters(
              { session_date: { _gte: windowFrom, _lte: windowTo } },
              sessionBranchFilter,
            ),
            fields: ['session_date', 'headcount_total', 'branch'],
            sort: '-session_date,id',
            page,
            limit: 1000,
          })
          rows.push(...result.data)
          if (result.data.length < 1000) break
          page += 1
        }
        const weekly = new Map<string, { total: number; branch: string | null }>()
        for (const row of rows) {
          const day = new Date(`${String(row.session_date)}T00:00:00Z`)
          if (Number.isNaN(day.getTime())) continue
          const offset = (day.getUTCDay() + 6) % 7
          const weekStart = new Date(day.getTime() - offset * 86_400_000)
            .toISOString()
            .slice(0, 10)
          const bucket = weekly.get(weekStart) ?? { total: 0, branch: null }
          bucket.total += Number(row.headcount_total ?? 0)
          bucket.branch = row.branch ? String(row.branch) : bucket.branch
          weekly.set(weekStart, bucket)
        }
        return {
          data: [...weekly.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([week, bucket]) => ({
              date: week,
              total: bucket.total,
              branch_name: names.get(bucket.branch ?? '') ?? null,
            })),
          meta: { total: weekly.size, page: 1, limit: -1 },
        }
      })(),
      { data: [], meta: { total: 0, page: 1, limit: -1 } },
    ),
    settleSection(
      'welfareCases',
      can(scope, 'welfare_cases', 'read')
        ? listItems<WelfareCaseRow>(event, scope, 'welfare_cases', {
            filter: mergeFilters(
              { status: { _in: ['open', 'in_progress'] } },
              branchFilter,
            ),
            fields: WELFARE_FIELDS,
            sort: '-opened_at',
            limit: 5,
          })
        : Promise.resolve({ data: [], meta: { total: 0, page: 1, limit: 5 } }),
      { data: [], meta: { total: 0, page: 1, limit: 5 } },
    ),
    settleSection(
      'peopleSummary',
      can(scope, 'people', 'read')
        ? collectPeopleSummary(
            event,
            scope,
            effectiveBranchIds,
            filterBsc ? [filterBsc] : undefined,
          )
        : Promise.resolve(null),
      null,
    ),
    settleSection(
      'sundayClasses',
      canSundaySchool
        ? listItems<{
            id: string | number
            class_name: string
            branch: string | null
            students_count: number | null
            status: string | null
          }>(event, scope, 'sunday_school_classes', {
            filter: sundayClassFilter,
            fields: SUNDAY_SCHOOL_FIELDS,
            sort: 'class_name',
            limit: -1,
          })
        : Promise.resolve({ data: [], meta: { total: 0, page: 1, limit: -1 } }),
      { data: [], meta: { total: 0, page: 1, limit: -1 } },
    ),
    settleSection(
      'sundaySessions',
      canSundaySchool && canSessions
        ? listItems<{
            id: string | number
            session_date: string
            session_name: string | null
            headcount_total: number | null
            branch: string | null
          }>(event, scope, 'attendance_sessions', {
            filter: mergeFilters(
              { session_type: { _eq: 'sunday_school' } },
              sessionBranchFilter,
            ),
            fields: ['id', 'session_date', 'session_name', 'headcount_total', 'branch'],
            sort: '-session_date',
            limit: 5,
          })
        : Promise.resolve({ data: [], meta: { total: 0, page: 1, limit: 5 } }),
      { data: [], meta: { total: 0, page: 1, limit: 5 } },
    ),
    settleSection(
      'attendanceByType',
      // Per-service averages (board convention Dec 2026): each service type
      // averaged on its own — Devotional is the headline Sunday service,
      // Elementary / Sunday School / Evening (Revival) / Youth are sub-cards.
      // One read per type, chunked at 1000/page with the 429-tolerant helper.
      (async () => {
        const types = [
          'devotional',
          'revival_service',
          'sunday_school',
          'elementary',
          'youth_service',
        ] as const
        const results: Array<{
          type: string
          label: string
          frequency: number
          avg: number | null
          priorAvg: number | null
        }> = []
        for (const type of types) {
          const readWindow = async (from: string, to: string) => {
            // Frequency = unique Sundays (dates), not branch rows: one
            // Sunday has ~30 branch rows, so counting rows inflates it
            // (147 vs the 5 Sundays actually held). Average = the zone's
            // total attendance on a typical Sunday.
            let total = 0
            const dates = new Set<string>()
            let page = 1
            for (;;) {
              const result = await listItems<{
                headcount_total: number | null
                session_date: string
              }>(event, scope, 'attendance_sessions', {
                filter: mergeFilters(
                  {
                    session_type: { _eq: type },
                    session_date: { _gte: from, _lte: to },
                  },
                  sessionBranchFilter,
                ),
                fields: ['headcount_total', 'session_date'],
                page,
                limit: 1000,
              })
              for (const row of result.data) {
                const value = Number(row.headcount_total ?? 0)
                if (value > 0) {
                  total += value
                  dates.add(String(row.session_date))
                }
              }
              if (result.data.length < 1000) break
              page += 1
            }
            return { total, frequency: dates.size }
          }
          const currentWindow = await readWindow(windowFrom, windowTo)
          const priorWindow = await readWindow(priorFrom, priorTo)
          results.push({
            type,
            label: type,
            frequency: currentWindow.frequency,
            avg:
              currentWindow.frequency > 0
                ? Math.round(currentWindow.total / currentWindow.frequency)
                : null,
            priorAvg:
              priorWindow.frequency > 0
                ? Math.round(priorWindow.total / priorWindow.frequency)
                : null,
          })
        }
        return results
      })(),
      [] as Array<{
        type: string
        label: string
        frequency: number
        avg: number | null
        priorAvg: number | null
      }>,
    ),
  ])
  const people = peopleResult.value
  const branches = branchesResult.value
  const upcomingEvents = upcomingEventsResult.value
  const followUps = followUpsResult.value
  const currentSessions = currentSessionsResult.value
  const priorSessions = priorSessionsResult.value
  const trendSessions = trendSessionsResult.value
  const welfareCases = welfareCasesResult.value
  const peopleSummary = peopleSummaryResult.value
  const sundayClasses = sundayClassesResult.value
  const sundaySessions = sundaySessionsResult.value
  const attendanceByType = attendanceByTypeResult.value

  const upcomingIds = upcomingEvents.data.map((row) => String(row.id))
  const upcomingRegistrationsResult = await settleSection(
    'upcomingRegistrations',
    upcomingIds.length > 0
      ? countItems(event, scope, 'event_registrations', {
          _and: [
            { event: { _in: upcomingIds } },
            { registration_status: { _neq: 'cancelled' } },
          ],
        })
      : Promise.resolve(0),
    0,
  )
  const upcomingRegistrations = upcomingRegistrationsResult.value

  const openFollowUpsResult = await settleSection(
    'openFollowUps',
    countItems(
      event,
      scope,
      'visitors',
      mergeFilters({ status: { _in: ['new', 'follow_up'] } }, branchFilter),
    ),
    0,
  )
  const openFollowUps = openFollowUpsResult.value

  const openWelfareResult = await settleSection(
    'openWelfare',
    can(scope, 'welfare_cases', 'read')
      ? countItems(
          event,
          scope,
          'welfare_cases',
          mergeFilters({ status: { _in: ['open', 'in_progress'] } }, branchFilter),
        )
      : Promise.resolve(0),
    0,
  )
  const openWelfare = openWelfareResult.value

  // New registrations (dashboard recent-joiners): the newest active records
  // in scope, names included — the same directory data the reader already
  // sees on the people/household lists, so no new PII surface. People gate
  // on the people read grant; families reuse the household gate below.
  const canSeePeople = can(scope, 'people', 'read')
  const recentJoinsResult = await settleSection(
    'recentJoins',
    (async () => {
      const [recentPeople, recentHouseholds] = await Promise.all([
        canSeePeople
          ? listItems<Record<string, unknown>>(event, scope, 'people', {
              filter: mergeFilters(
                { status: { _eq: 'active' } },
                branchFilter,
                bscPredicate,
              ),
              fields: [
                'id',
                'first_name',
                'last_name',
                'member_since',
                'created_at',
                'branch',
              ],
              sort: '-created_at',
              limit: 5,
            })
          : Promise.resolve({ data: [], meta: { total: 0, page: 1, limit: 5 } }),
        canHouseholds
          ? listItems<Record<string, unknown>>(event, scope, 'households', {
              filter: mergeFilters({ status: { _eq: 'active' } }, branchFilter),
              fields: ['id', 'name', 'created_at', 'branch'],
              sort: '-created_at',
              limit: 5,
            })
          : Promise.resolve({ data: [], meta: { total: 0, page: 1, limit: 5 } }),
      ])
      const personName = (row: Record<string, unknown>): string =>
        [row.first_name, row.last_name]
          .map((part) => String(part ?? '').trim())
          .filter(Boolean)
          .join(' ') || 'Unnamed person'
      return {
        people: recentPeople.data.map((row) => ({
          id: String(row.id),
          name: personName(row),
          date: joinDateOf({
            member_since: row.member_since,
            created_at: row.created_at,
          }),
          branch_name:
            typeof row.branch === 'string' ? (names.get(row.branch) ?? null) : null,
        })),
        households: recentHouseholds.data.map((row) => ({
          id: String(row.id),
          name: String(row.name ?? '').trim() || 'Unnamed family',
          date: joinDateOf({ member_since: null, created_at: row.created_at }),
          branch_name:
            typeof row.branch === 'string' ? (names.get(row.branch) ?? null) : null,
        })),
      }
    })(),
    { people: [], households: [] },
  )
  const recentJoins = recentJoinsResult.value

  const currentAttendance = currentSessions.data.reduce(
    (sum, session) => sum + Number(session.headcount_total ?? 0),
    0,
  )
  const priorAttendance = priorSessions.data.reduce(
    (sum, session) => sum + Number(session.headcount_total ?? 0),
    0,
  )

  // The trend section is already weekly-bucketed points (see attendanceTrend
  // settleSection above); the old per-session remap produced undefined dates
  // and zeroed the chart.
  const attendanceTrend: DashboardAttendancePoint[] = [
    ...(trendSessions.data as unknown as DashboardAttendancePoint[]),
  ]

  const upcomingRegistrationCounts = new Map<string, number>()
  const registrationsBreakdownResult = await settleSection(
    'registrationsBreakdown',
    (async () => {
      if (upcomingIds.length === 0) return []
      const registrations = await listItems<{
        event: string
        registration_status: string
      }>(event, scope, 'event_registrations', {
        filter: {
          _and: [
            { event: { _in: upcomingIds } },
            { registration_status: { _neq: 'cancelled' } },
          ],
        },
        fields: ['event', 'registration_status'],
        limit: -1,
      })
      return registrations.data
    })(),
    [],
  )
  for (const registration of registrationsBreakdownResult.value) {
    const key = String(registration.event)
    upcomingRegistrationCounts.set(key, (upcomingRegistrationCounts.get(key) ?? 0) + 1)
  }

  const upcomingRows: EventRow[] = upcomingEvents.data.map((row) => ({
    ...row,
    id: String(row.id),
    branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
    registered_count: upcomingRegistrationCounts.get(String(row.id)) ?? 0,
    confirmed_count: 0,
    attended_count: 0,
  }))

  const visitorRows: VisitorRow[] = followUps.data.map((row) => ({
    ...row,
    id: String(row.id),
    branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
    person_name: null,
  }))

  const welfareRows: WelfareCaseRow[] = welfareCases.data.map((row) => ({
    ...row,
    id: String(row.id),
    branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
    person_name: null,
    contribution_total: '0.00',
    event_count: 0,
  }))

  // AFC-577 Sunday School summary: class count + total enrolment from the
  // scoped active classes, plus the 5 most recent sunday_school sessions.
  // The model holds no class schedule, so there is no "next sessions" list
  // to show -- recent sessions are what the model supports.
  const sundayClassRows: SundaySchoolClassRow[] = sundayClasses.data.map((row) => ({
    id: String(row.id),
    class_name: row.class_name,
    branch: row.branch,
    zone: null,
    teacher: null,
    students_count: row.students_count,
    status: (row.status ?? 'active') as SundaySchoolClassRow['status'],
    branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
  }))
  const sundayEnrolment = sundayClassRows.reduce(
    (sum, row) => sum + Number(row.students_count ?? 0),
    0,
  )
  const sundayTopClasses = [...sundayClassRows]
    .sort(
      (a, b) =>
        Number(b.students_count ?? 0) - Number(a.students_count ?? 0) ||
        a.class_name.localeCompare(b.class_name),
    )
    .slice(0, 5)
  const sundaySessionRows: DashboardSundaySession[] = sundaySessions.data.map(
    (session) => ({
      id: String(session.id),
      session_date: session.session_date,
      total: Number(session.headcount_total ?? 0),
      branch_name: session.branch ? (names.get(String(session.branch)) ?? null) : null,
    }),
  )

  // AFC-577 upcoming birthdays/anniversaries: staff-only, same scoping as
  // visitor follow-ups (celebrationsVisible). Two scoped sources merged into
  // one next-30-day list: approved/published birthday + anniversary
  // celebrations (recurring rows projected into the window with the shared
  // calendar mapper, so the widget agrees with the calendar feed), plus
  // month/day matches on people.date_of_birth. The DOB half runs only when
  // the caller's role may read the DOB field at all; neither half puts a
  // full date of birth, birth year, or age in the payload.
  // Page-level filters (dashboard PageFilterBar): explicit branch / zone /
  // area narrow inside the caller's scope (never outside it — the scope
  // predicate below still applies), and date_from/date_to slide the
  // celebration window. Sanitised: ISO dates or ignored, branch/zone/area
  // are plain ids.
  if (filterBranch && !scope.isArea && !scope.branchIds.includes(filterBranch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  if (filterZone && !scope.isArea && !scope.zoneIds.includes(filterZone)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That zone is outside your scope',
      data: { code: 'zone_out_of_scope' },
    })
  }
  if (filterArea && !scope.isArea && scope.areaId !== filterArea) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }
  const celebrationScopePred = mergeFilters(
    scope.isArea
      ? undefined
      : scope.zoneIds.length > 0
        ? { zone: { _in: scope.zoneIds } }
        : { branch: { _in: scope.branchIds } },
    filterBranch ? { branch: { _eq: filterBranch } } : undefined,
    filterZone ? { zone: { _eq: filterZone } } : undefined,
    filterArea ? { area: { _eq: filterArea } } : undefined,
  )
  // AFC-639a: celebrations (celebrations + people-DOB reads) degrade as one
  // section. A denied celebrations/people read yields [] with a named
  // warning; sibling sections stay intact.
  const celebrationsResult = await settleSection(
    'celebrations',
    (async (): Promise<DashboardCelebrationItem[]> => {
      if (!celebrationsVisible) return []
      let celebrationItems: DashboardCelebrationItem[]
      // Celebrations half: scoped like the feed (area sees all; zone staff
      // see their zones; branch staff see their branches). Recurring rows are
      // read whole and projected in code because Directus cannot express
      // EXTRACT(month/day) -- the same approach as collectCelebrations.
      const scopePred = celebrationScopePred
      const celebrationRows: Array<Record<string, unknown>> = []
      let celebrationPage = 1
      for (;;) {
        const result = await listItems<Record<string, unknown>>(
          event,
          scope,
          'celebrations',
          {
            filter: mergeFilters(
              scopePred,
              { status: { _in: ['approved', 'published'] } },
              { type: { _in: ['birthday', 'wedding_anniversary'] } },
              {
                _or: [
                  { is_recurring: { _eq: true } },
                  { event_date: { _gte: celebrationFrom, _lte: celebrationTo } },
                ],
              },
            ),
            fields: CELEBRATION_DASH_FIELDS,
            limit: 200,
            page: celebrationPage,
          },
        )
        celebrationRows.push(...result.data)
        if (result.data.length < 200 || celebrationRows.length >= result.meta.total) break
        celebrationPage += 1
      }
      const feedRows = celebrationRows as unknown as FeedCelebrationRow[]
      const occurrences = celebrationsToCalendarItems(feedRows, {
        from: celebrationFrom,
        to: celebrationTo,
      })
      const byId = new Map(feedRows.map((row) => [String(row.id), row]))
      const celebrationPersonIds = [
        ...new Set(occurrences.map((item) => String(byId.get(item.id)?.person ?? ''))),
      ].filter(Boolean)
      const celebrationPeople = new Map<string, Record<string, unknown>>()
      for (let i = 0; i < celebrationPersonIds.length; i += 100) {
        const chunk = celebrationPersonIds.slice(i, i + 100)
        const result = await listItems<Record<string, unknown>>(event, scope, 'people', {
          filter: { id: { _in: chunk } },
          fields: ['id', 'first_name', 'last_name', 'preferred_name', 'is_minor'],
          limit: 100,
        })
        for (const row of result.data) celebrationPeople.set(String(row.id), row)
      }
      // DOBs for the linked people (age only travels as an integer).
      const celebrationDobIds = [
        ...new Set(
          occurrences
            .map((item) => String(byId.get(item.id)?.person ?? ''))
            .filter(Boolean),
        ),
      ]
      for (let i = 0; i < celebrationDobIds.length; i += 100) {
        const chunk = celebrationDobIds.slice(i, i + 100)
        const result = await listItems<Record<string, unknown>>(event, scope, 'people', {
          filter: { id: { _in: chunk } },
          fields: ['id', 'date_of_birth'],
          limit: 100,
        })
        for (const row of result.data) {
          celebrationPeople.set(`dob:${String(row.id)}`, row as Record<string, unknown>)
        }
      }
      celebrationItems = occurrences.map((item) => {
        const row = byId.get(item.id)
        const person = celebrationPeople.get(String(row?.person ?? ''))
        const dobRow = celebrationPeople.get(`dob:${String(row?.person ?? '')}`)
        const dob =
          typeof dobRow?.date_of_birth === 'string' ? dobRow.date_of_birth : null
        return {
          kind: 'celebration' as const,
          id: item.id,
          name: person ? personDisplayName(person) : 'Unnamed',
          label: String(row?.type ?? 'celebration').replace(/_/g, ' '),
          date: item.date,
          branch_name: row?.branch ? (names.get(String(row.branch)) ?? null) : null,
          turning_age: dob ? turningAgeAt(dob, item.date) : null,
          person_is_minor:
            typeof person?.is_minor === 'boolean' ? (person.is_minor as boolean) : null,
          href: `/celebrations/${item.id}`,
        }
      })

      // People-DOB half: month/day matches on active people in scope. Runs
      // only for roles that may read date_of_birth (super/area/branch admin
      // per FIELD_RESTRICTIONS); anyone else gets the celebrations half only.
      if (!isHidden(scope, 'people', 'date_of_birth')) {
        const birthdayItems: DashboardCelebrationItem[] = []
        let personPage = 1
        for (;;) {
          const result = await listItems<Record<string, unknown>>(
            event,
            scope,
            'people',
            {
              filter: mergeFilters(
                branchFilter,
                { status: { _eq: 'active' } },
                {
                  date_of_birth: { _nnull: true },
                },
              ),
              fields: BIRTHDAY_PERSON_FIELDS,
              limit: 200,
              page: personPage,
            },
          )
          for (const row of result.data) {
            const md = monthDayOf(String(row.date_of_birth ?? ''))
            if (!md) continue
            const occurrence = occurrenceInWindow(
              md.month,
              md.day,
              celebrationFrom,
              celebrationTo,
            )
            if (!occurrence) continue
            birthdayItems.push({
              kind: 'birthday',
              id: String(row.id),
              name: personDisplayName(row),
              label: 'birthday',
              date: occurrence,
              branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
              turning_age: turningAgeAt(String(row.date_of_birth ?? ''), occurrence),
              person_is_minor:
                typeof row.is_minor === 'boolean' ? (row.is_minor as boolean) : null,
              href: `/people/${String(row.id)}`,
            })
          }
          if (result.data.length < 200) break
          personPage += 1
        }
        // Merge, de-duplicating people who also have a birthday celebration
        // row (the named celebration wins over the derived DOB match). The
        // join is by person id, never by name (names are not unique).
        const celebratedPersonIds = new Set(
          celebrationItems
            .filter((item) => item.label === 'birthday')
            .map((item) => String(byId.get(item.id)?.person ?? '')),
        )
        for (const item of birthdayItems) {
          if (celebratedPersonIds.has(item.id)) continue
          celebrationItems.push(item)
        }
      }
      celebrationItems = celebrationItems
        .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
        .slice(0, 10)
      if (!showBirthdayAge) {
        for (const item of celebrationItems) {
          if (item.kind === 'birthday' || item.label === 'birthday')
            item.turning_age = null
        }
      }
      return celebrationItems
    })(),
    [],
  )
  const celebrationItems = celebrationsResult.value

  const family = peopleSummary?.family ?? {
    households: 0,
    avg_members: 0,
    unlinked_people: 0,
  }
  const householdsVisible = canHouseholds && (peopleSummary?.households_visible ?? false)

  const hasRequestFilter = Boolean(filterBranch || filterZone || filterArea)
  const baseLabel = scope.isArea
    ? 'All branches'
    : scope.branchIds
        .map((id) => names.get(id) ?? id)
        .filter(Boolean)
        .join(', ') || 'No branch'
  const centreLabel =
    filterCentre && pickedCentreName
      ? `${pickedCentreName} Conference Centre`
      : filterBsc
        ? `${pickedBscName ?? 'Bible Study Centre'} Bible Study Centre`
        : null
  const label =
    centreLabel ??
    (hasRequestFilter || filterBsc || filterCentre
      ? `${baseLabel} (filtered)`
      : baseLabel)

  const warnings: BranchSectionWarning[] = []
  for (const section of [
    namesResult,
    peopleResult,
    branchesResult,
    upcomingEventsResult,
    followUpsResult,
    currentSessionsResult,
    priorSessionsResult,
    trendSessionsResult,
    welfareCasesResult,
    peopleSummaryResult,
    sundayClassesResult,
    sundaySessionsResult,
    attendanceByTypeResult,
    recentJoinsResult,
    upcomingRegistrationsResult,
    openFollowUpsResult,
    openWelfareResult,
    registrationsBreakdownResult,
    celebrationsResult,
  ]) {
    if (section.warning) warnings.push(section.warning)
  }

  return {
    scope: {
      isArea: scope.isArea,
      label,
      branchCount: branches.data.length,
    },
    metrics: {
      people,
      upcomingEvents: upcomingEvents.meta.total,
      upcomingRegistrations,
      attendanceCurrent: currentAttendance,
      attendancePrior: priorAttendance,
      attendanceByType,
      openFollowUps,
      openWelfare,
      households: family.households,
      unlinkedPeople: family.unlinked_people,
      sundaySchoolClasses: canSundaySchool ? sundayClassRows.length : 0,
      sundaySchoolEnrolment: canSundaySchool ? sundayEnrolment : 0,
      upcomingCelebrations: celebrationItems.length,
    },
    window: { from: windowFrom, to: windowTo },
    attendanceTrend,
    upcomingEvents: upcomingRows,
    followUps: visitorRows,
    welfareCases: welfareRows,
    family: {
      households: family.households,
      avg_members: family.avg_members,
      unlinked_people: family.unlinked_people,
      households_visible: householdsVisible,
    },
    recentJoins: {
      people: recentJoins.people,
      households: recentJoins.households,
      households_visible: householdsVisible,
    },
    sundaySchool: {
      classes: canSundaySchool ? sundayClassRows.length : 0,
      enrolment: canSundaySchool ? sundayEnrolment : 0,
      visible: canSundaySchool,
    },
    sundaySchoolClasses: canSundaySchool ? sundayTopClasses : [],
    sundaySchoolSessions: canSundaySchool ? sundaySessionRows : [],
    upcomingCelebrations: celebrationItems,
    branches: branches.data.map((branch) => ({
      ...(branch as unknown as DashboardData['branches'][number]),
      id: String(branch.id),
    })),
    warnings,
  }
})
