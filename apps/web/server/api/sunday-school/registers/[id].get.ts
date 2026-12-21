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
  throwStoreUnavailable,
} from '../../../utils/portal'

type AwayStatus = 'in_school' | 'travelling' | 'sick' | 'other'

function normalizeAwayStatus(value: string | null): AwayStatus | null {
  return value === 'in_school' ||
    value === 'travelling' ||
    value === 'sick' ||
    value === 'other'
    ? value
    : null
}

export interface SundaySchoolRegisterStudent {
  id: string
  display_name: string
  age: number | null
  gender: string | null
  branch_name: string | null
  present: boolean
  notes: string | null
  away_status: 'in_school' | 'travelling' | 'sick' | 'other' | null
  away_note: string | null
}

/**
 * GET /api/sunday-school/registers/:id — one Sunday register with the
 * class's enrolled students and their present flags (the marking sheet).
 * Attendance rows stored by this route are present-only; an enrolled
 * student with no row is absent.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_registers', 'read')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A register id is required' })

  try {
    const register = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_registers',
      id,
      {
        fields: [
          'id',
          'class',
          'branch',
          'zone',
          'service_date',
          'teacher_person',
          'teacher_assistant_person',
          'combined_class',
          'extended_into_devotional',
          'notes',
          'created_at',
        ],
        scope: scopeFilter(scope),
      },
    )

    const classRow = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_classes',
      String(register.class),
      {
        fields: [
          'id',
          'class_name',
          'branch',
          'level',
          'age_min',
          'age_max',
          'language',
          'gender',
        ],
      },
    ).catch(() => null)

    const names = await branchNames(event, scope).catch(() => new Map<string, string>())

    let teacherName: string | null = null
    let assistantName: string | null = null
    const staffIds = [register.teacher_person, register.teacher_assistant_person].filter(
      (v): v is string => typeof v === 'string' && v.length > 0,
    )
    const staffNames = new Map<string, string>()
    if (staffIds.length > 0 && can(scope, 'people', 'read')) {
      const staff = await listItems<{
        id: string | number
        first_name: string
        last_name: string
        preferred_name: string | null
      }>(event, scope, 'people', {
        filter: mergeFilters({ id: { _in: staffIds } }, scopeFilter(scope)),
        fields: ['id', 'first_name', 'last_name', 'preferred_name'],
        limit: staffIds.length,
      }).catch(() => ({ data: [] as never[] }))
      for (const row of staff.data as Array<Record<string, unknown>>) {
        staffNames.set(
          String(row.id),
          String(row.preferred_name ?? '') ||
            [row.first_name, row.last_name].filter(Boolean).join(' ') ||
            String(row.id),
        )
      }
    }
    if (register.teacher_person) {
      teacherName = staffNames.get(String(register.teacher_person)) ?? null
    }
    if (register.teacher_assistant_person) {
      assistantName = staffNames.get(String(register.teacher_assistant_person)) ?? null
    }

    const enrolmentRows = await listItems<{
      person: string | null
      notes: string | null
      away_status: string | null
      away_note: string | null
    }>(event, scope, 'sunday_school_enrolments', {
      filter: mergeFilters(
        { class: { _eq: String(register.class) } },
        scopeFilter(scope),
      ),
      fields: ['person', 'notes', 'away_status', 'away_note'],
      limit: -1,
    }).catch(() => ({
      data: [] as Array<{
        person: string | null
        notes: string | null
        away_status: string | null
        away_note: string | null
      }>,
    }))
    const careByPerson = new Map(
      enrolmentRows.data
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
    const enrolledIds = enrolmentRows.data
      .map((r) => r.person)
      .filter((v): v is string => typeof v === 'string' && v.length > 0)
    const enrolled =
      can(scope, 'people', 'read') && enrolledIds.length > 0
        ? await listItems<Record<string, unknown>>(event, scope, 'people', {
            filter: mergeFilters({ id: { _in: enrolledIds } }, scopeFilter(scope)),
            fields: [
              'id',
              'first_name',
              'last_name',
              'preferred_name',
              'date_of_birth',
              'gender',
              'branch',
              'status',
            ],
            sort: 'last_name,first_name',
            limit: -1,
          }).catch(() => ({ data: [] as Record<string, unknown>[] }))
        : { data: [] as Record<string, unknown>[] }

    const marks = await listItems<{ person: string | null; present: boolean | null }>(
      event,
      scope,
      'sunday_school_attendance',
      {
        filter: { register: { _eq: id } },
        fields: ['person', 'present'],
        limit: -1,
      },
    ).catch(() => ({
      data: [] as Array<{ person: string | null; present: boolean | null }>,
    }))
    const presentIds = new Set(
      marks.data
        .filter((m) => m.present !== false && m.person)
        .map((m) => String(m.person)),
    )

    const students: SundaySchoolRegisterStudent[] = enrolled.data.map((person) => {
      const care = careByPerson.get(String(person.id))
      return {
        id: String(person.id),
        display_name:
          String(person.preferred_name ?? '') ||
          [person.first_name, person.last_name].filter(Boolean).join(' ') ||
          'Unnamed',
        age: ageFromDob((person.date_of_birth as string | null) ?? null),
        gender: (person.gender as string | null) ?? null,
        branch_name: person.branch ? (names.get(String(person.branch)) ?? null) : null,
        present: presentIds.has(String(person.id)),
        notes: care?.notes ?? null,
        away_status: care?.away_status ?? null,
        away_note: care?.away_note ?? null,
      }
    })
    const presentCount = students.filter((s) => s.present).length
    const awayCount = students.filter((s) => s.away_status && !s.present).length
    const absentCount = students.filter((s) => !s.away_status && !s.present).length

    return {
      data: {
        ...register,
        id: String(register.id),
        class_name: classRow ? String(classRow.class_name ?? '') : null,
        class_level: classRow ? ((classRow.level as string | null) ?? null) : null,
        teacher_name: teacherName,
        assistant_name: assistantName,
        students,
        present_count: presentCount,
        absent_count: absentCount,
        away_count: awayCount,
        enrolled_count: students.length,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
