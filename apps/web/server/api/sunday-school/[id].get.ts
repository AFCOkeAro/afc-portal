import type { SundaySchoolClass } from '@afc/shared'
import {
  ageFromDob,
  branchNames,
  can,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
} from '../../utils/portal'

const CLASS_FIELDS = [
  'id',
  'class_name',
  'branch',
  'zone',
  'area',
  'level',
  'age_min',
  'age_max',
  'language',
  'gender',
  'teacher',
  'students_count',
  'status',
]

const SESSION_FIELDS = [
  'id',
  'branch',
  'session_date',
  'session_name',
  'session_type',
  'headcount_total',
]

type AwayStatus = 'in_school' | 'travelling' | 'sick' | 'other'

function normalizeAwayStatus(value: string | null): AwayStatus | null {
  return value === 'in_school' ||
    value === 'travelling' ||
    value === 'sick' ||
    value === 'other'
    ? value
    : null
}

export interface SundaySchoolClassDetail extends SundaySchoolClass {
  branch_name: string | null
  teacher_name: string | null
  current_year: number
  total_teachers_year: number
  classes_held_year: number
  attendanceHistory: Array<{
    id: string
    service_date: string
    teacher_name: string | null
    assistant_name: string | null
    present_count: number
    absent_count: number
    away_count: number
    total_count: number
  }>
  anniversariesByMonth: number[]
  /** Named birthday list (month/day + name only — never year or age). */
  birthdays: Array<{ id: string; name: string; month: number; day: number }>
  /** Named wedding-anniversary list (month/day + name only). */
  anniversaries: Array<{ id: string; name: string; month: number; day: number }>
  enrolled: Array<{
    id: string
    display_name: string
    age: number | null
    gender: string | null
    branch_name: string | null
    guardian: string | null
    guardian_name: string | null
    guardian_phone: string | null
    has_parent_in_church: boolean
    notes: string | null
    away_status: 'in_school' | 'travelling' | 'sick' | 'other' | null
    away_note: string | null
  }>
  /** Five most recent sunday_school sessions for the class branch (events rail). */
  sessions: Array<{
    id: string
    session_date: string
    session_name: string | null
    total: number | null
    branch_name: string | null
  }>
  /**
   * Birthdays-by-month histogram for the class branch (chart rail).
   * Month counts only (index 0 = January) — never a DOB, year, or age.
   * Empty unless the caller may read people.
   */
  birthdaysByMonth: number[]
}

function monthDay(value: unknown): { month: number; day: number } | null {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return null
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return { month, day }
}

/**
 * GET /api/sunday-school/:id — class detail with events + birthday rails.
 *
 * Scoping mirrors the list route: a class outside the caller's scope is a
 * 404, never a foreign class. Students are NOT invented here — the model
 * holds no enrolment join, so the page reuses the existing scoped
 * /api/people?search=&branch= pool (searchable select, no new privilege)
 * and the sessions rail below. The birthday rail aggregates month counts
 * from branch-scoped people rows and returns counts only, so no DOB, age,
 * or minor identity leaves the server beyond what /api/people already
 * exposes through its own hidden-field stripping.
 */
export default defineEventHandler(async (event): Promise<SundaySchoolClassDetail> => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'read')

  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A class id is required' })

  const row = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'sunday_school_classes',
    id,
    {
      fields: CLASS_FIELDS,
      scope: scope.isArea
        ? {}
        : {
            _or: [{ branch: { _in: scope.branchIds } }, { branch: { _null: true } }],
          },
    },
  )

  const names = await branchNames(event, scope)
  const branchName = row.branch ? (names.get(String(row.branch)) ?? null) : null

  let teacherName: string | null = null
  if (row.teacher && can(scope, 'people', 'read')) {
    try {
      const teacher = await findScopedItem<{
        first_name: string
        last_name: string
        preferred_name: string | null
      }>(event, scope, 'people', String(row.teacher), {
        fields: ['first_name', 'last_name', 'preferred_name'],
      })
      teacherName =
        teacher.preferred_name ||
        [teacher.first_name, teacher.last_name].filter(Boolean).join(' ') ||
        null
    } catch {
      teacherName = null
    }
  }

  let sessions: SundaySchoolClassDetail['sessions'] = []
  if (can(scope, 'attendance_sessions', 'read') && row.branch) {
    const recent = await listItems<{
      id: string | number
      session_date: string
      session_name: string | null
      headcount_total: number | null
      branch: string | null
    }>(event, scope, 'attendance_sessions', {
      filter: mergeFilters(
        { session_type: { _eq: 'sunday_school' } },
        { branch: { _eq: String(row.branch) } },
      ),
      fields: SESSION_FIELDS,
      sort: '-session_date',
      limit: 5,
    })
    sessions = recent.data.map((session) => ({
      id: String(session.id),
      session_date: session.session_date,
      session_name: session.session_name,
      total: session.headcount_total,
      branch_name: session.branch ? (names.get(String(session.branch)) ?? null) : null,
    }))
  }

  const birthdaysByMonth = new Array<number>(12).fill(0)
  const anniversariesByMonth = new Array<number>(12).fill(0)
  const birthdays: SundaySchoolClassDetail['birthdays'] = []
  const anniversaries: SundaySchoolClassDetail['anniversaries'] = []

  // Enrolled students via the join table (0151), best-effort names/ages,
  // guardian links (elementary parent visibility) and class month counts.
  const enrolled: SundaySchoolClassDetail['enrolled'] = []
  try {
    const enrolments = await listItems<{
      person: string | null
      notes: string | null
      away_status: string | null
      away_note: string | null
    }>(event, scope, 'sunday_school_enrolments', {
      filter: mergeFilters({ class: { _eq: id } }, scopeFilter(scope)),
      fields: ['person', 'notes', 'away_status', 'away_note'],
      limit: -1,
    })
    const careByPerson = new Map(
      enrolments.data
        .filter((r) => typeof r.person === 'string' && r.person.length > 0)
        .map((r) => [
          String(r.person),
          {
            notes: r.notes ?? null,
            away_status: normalizeAwayStatus(r.away_status),
            away_note: r.away_note ?? null,
          },
        ]),
    )
    const enrolledIds = enrolments.data
      .map((r) => r.person)
      .filter((v): v is string => typeof v === 'string' && v.length > 0)
    if (enrolledIds.length > 0 && can(scope, 'people', 'read')) {
      const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
        filter: mergeFilters({ id: { _in: enrolledIds } }, scopeFilter(scope)),
        fields: [
          'id',
          'first_name',
          'last_name',
          'preferred_name',
          'date_of_birth',
          'marriage_date',
          'gender',
          'branch',
          'guardian',
        ],
        sort: 'last_name,first_name',
        limit: -1,
      })
      const guardianIds = [
        ...new Set(
          people.data
            .map((person) => person.guardian)
            .filter((v): v is string => typeof v === 'string' && v.length > 0),
        ),
      ]
      const guardians = new Map<
        string,
        {
          name: string
          phone: string | null
          attending: boolean
        }
      >()
      if (guardianIds.length > 0) {
        const guardianRows = await listItems<Record<string, unknown>>(
          event,
          scope,
          'people',
          {
            filter: mergeFilters({ id: { _in: guardianIds } }, scopeFilter(scope)),
            fields: [
              'id',
              'first_name',
              'last_name',
              'preferred_name',
              'phone',
              'membership_status',
              'status',
            ],
            limit: guardianIds.length,
          },
        ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
        for (const g of guardianRows.data) {
          const name =
            String(g.preferred_name ?? '').trim() ||
            [g.first_name, g.last_name].filter(Boolean).join(' ').trim() ||
            'Parent / guardian'
          guardians.set(String(g.id), {
            name,
            phone: typeof g.phone === 'string' ? g.phone : null,
            attending:
              g.status === 'active' && String(g.membership_status ?? '') !== 'inactive',
          })
        }
      }
      for (const person of people.data) {
        const guardianId = person.guardian ? String(person.guardian) : null
        const guardian = guardianId ? guardians.get(guardianId) : undefined
        const personId = String(person.id)
        const displayName =
          String(person.preferred_name ?? '') ||
          [person.first_name, person.last_name].filter(Boolean).join(' ') ||
          'Unnamed'
        const dob = monthDay(person.date_of_birth)
        if (dob !== null) {
          birthdaysByMonth[dob.month - 1] = (birthdaysByMonth[dob.month - 1] ?? 0) + 1
          birthdays.push({
            id: personId,
            name: displayName,
            month: dob.month,
            day: dob.day,
          })
        }
        const anniv = monthDay(person.marriage_date)
        if (anniv !== null) {
          anniversariesByMonth[anniv.month - 1] =
            (anniversariesByMonth[anniv.month - 1] ?? 0) + 1
          anniversaries.push({
            id: personId,
            name: displayName,
            month: anniv.month,
            day: anniv.day,
          })
        }
        const care = careByPerson.get(personId)
        enrolled.push({
          id: personId,
          display_name: displayName,
          age: ageFromDob((person.date_of_birth as string | null) ?? null),
          gender: (person.gender as string | null) ?? null,
          branch_name: person.branch ? (names.get(String(person.branch)) ?? null) : null,
          guardian: guardianId,
          guardian_name: guardian?.name ?? null,
          guardian_phone: guardian?.phone ?? null,
          has_parent_in_church: guardian?.attending === true,
          notes: care?.notes ?? null,
          away_status: care?.away_status ?? null,
          away_note: care?.away_note ?? null,
        })
      }
    }
  } catch {
    // Enrichment only.
  }

  const currentYear = new Date().getFullYear()
  let classesHeldYear = 0
  let totalTeachersYear = 0
  const attendanceHistory: SundaySchoolClassDetail['attendanceHistory'] = []
  try {
    const registers = await listItems<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_registers',
      {
        filter: mergeFilters({ class: { _eq: id } }, scopeFilter(scope)),
        fields: [
          'id',
          'service_date',
          'teacher_person',
          'teacher_assistant_person',
          'notes',
        ],
        sort: '-service_date',
        limit: -1,
      },
    )
    const yearRegisters = registers.data.filter((reg) =>
      String(reg.service_date ?? '').startsWith(`${currentYear}-`),
    )
    classesHeldYear = yearRegisters.length
    const staffIds = [
      ...new Set(
        yearRegisters
          .flatMap((reg) => [reg.teacher_person, reg.teacher_assistant_person])
          .filter((v): v is string => typeof v === 'string' && v.length > 0),
      ),
    ]
    const staffNames = new Map<string, string>()
    if (staffIds.length > 0 && can(scope, 'people', 'read')) {
      const staff = await listItems<Record<string, unknown>>(event, scope, 'people', {
        filter: mergeFilters({ id: { _in: staffIds } }, scopeFilter(scope)),
        fields: ['id', 'first_name', 'last_name', 'preferred_name'],
        limit: staffIds.length,
      }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
      for (const row of staff.data) {
        staffNames.set(
          String(row.id),
          String(row.preferred_name ?? '').trim() ||
            [row.first_name, row.last_name].filter(Boolean).join(' ').trim() ||
            String(row.id),
        )
      }
    }
    totalTeachersYear = staffIds.length
    const registerIds = yearRegisters.map((reg) => String(reg.id))
    const presentByRegister = new Map<string, Set<string>>()
    if (registerIds.length > 0) {
      const marks = await listItems<{
        register: string | null
        person: string | null
        present: boolean | null
      }>(event, scope, 'sunday_school_attendance', {
        filter: { register: { _in: registerIds } },
        fields: ['id', 'register', 'person', 'present'],
        limit: -1,
      }).catch(() => ({
        data: [] as Array<{
          register: string | null
          person: string | null
          present: boolean | null
        }>,
      }))
      for (const mark of marks.data) {
        if (mark.present === false || !mark.register || !mark.person) continue
        const key = String(mark.register)
        const set = presentByRegister.get(key) ?? new Set<string>()
        set.add(String(mark.person))
        presentByRegister.set(key, set)
      }
    }
    const awayIds = new Set(
      enrolled.filter((student) => student.away_status).map((student) => student.id),
    )
    for (const reg of yearRegisters) {
      const regId = String(reg.id)
      const presentSet = presentByRegister.get(regId) ?? new Set<string>()
      const presentCount = presentSet.size
      const awayCount = enrolled.filter(
        (student) => awayIds.has(student.id) && !presentSet.has(student.id),
      ).length
      const absentCount = enrolled.filter(
        (student) => !awayIds.has(student.id) && !presentSet.has(student.id),
      ).length
      attendanceHistory.push({
        id: regId,
        service_date: String(reg.service_date ?? ''),
        teacher_name: reg.teacher_person
          ? (staffNames.get(String(reg.teacher_person)) ?? null)
          : null,
        assistant_name: reg.teacher_assistant_person
          ? (staffNames.get(String(reg.teacher_assistant_person)) ?? null)
          : null,
        present_count: presentCount,
        absent_count: absentCount,
        away_count: awayCount,
        total_count: enrolled.length,
      })
    }
  } catch {
    // Enrichment only.
  }

  birthdays.sort((a, b) => a.month - b.month || a.day - b.day)
  anniversaries.sort((a, b) => a.month - b.month || a.day - b.day)

  return {
    ...(row as unknown as SundaySchoolClass),
    id: String(row.id),
    branch_name: branchName,
    enrolled,
    teacher_name: teacherName,
    sessions,
    birthdaysByMonth,
    anniversariesByMonth,
    birthdays,
    anniversaries,
    current_year: currentYear,
    total_teachers_year: totalTeachersYear,
    classes_held_year: classesHeldYear,
    attendanceHistory,
  }
})
