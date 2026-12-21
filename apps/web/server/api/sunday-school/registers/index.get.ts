import {
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
} from '../../../utils/portal'

/**
 * GET /api/sunday-school/registers?class=&branch=&from=&to=
 *
 * Scoped register list (recent Sundays first). Class and teacher names are
 * enriched best-effort when the caller holds those reads.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_registers', 'read')

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25))
  const iso = (value: unknown): string | undefined =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined
  const classId =
    typeof query.class === 'string' && query.class !== '' ? query.class : undefined
  const branch =
    typeof query.branch === 'string' && query.branch !== '' ? query.branch : undefined
  const from = iso(query.from)
  const to = iso(query.to)

  try {
    const result = await listItems<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_registers',
      {
        filter: mergeFilters(
          classId ? { class: { _eq: classId } } : undefined,
          branch ? { branch: { _eq: branch } } : undefined,
          from ? { service_date: { _gte: from } } : undefined,
          to ? { service_date: { _lte: to } } : undefined,
          scopeFilter(scope),
        ),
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
        sort: '-service_date',
        page,
        limit,
      },
    )

    const classIds = [...new Set(result.data.map((r) => String(r.class)))]
    const classNames = new Map<string, string>()
    if (classIds.length > 0) {
      const classes = await listItems<{ id: string | number; class_name: string }>(
        event,
        scope,
        'sunday_school_classes',
        {
          filter: mergeFilters({ id: { _in: classIds } }, scopeFilter(scope)),
          fields: ['id', 'class_name'],
          limit: classIds.length,
        },
      ).catch(() => ({ data: [] as Array<{ id: string | number; class_name: string }> }))
      for (const c of classes.data) classNames.set(String(c.id), c.class_name)
    }

    const teacherNames = new Map<string, string>()
    if (can(scope, 'people', 'read')) {
      const teacherIds = [
        ...new Set(
          result.data
            .flatMap((r) => [r.teacher_person, r.teacher_assistant_person])
            .filter((v): v is string => typeof v === 'string' && v.length > 0),
        ),
      ]
      if (teacherIds.length > 0) {
        const teachers = await listItems<{
          id: string | number
          first_name: string
          last_name: string
          preferred_name: string | null
        }>(event, scope, 'people', {
          filter: mergeFilters({ id: { _in: teacherIds } }, scopeFilter(scope)),
          fields: ['id', 'first_name', 'last_name', 'preferred_name'],
          limit: teacherIds.length,
        }).catch(() => ({ data: [] as never[] }))
        for (const t of teachers.data as Array<Record<string, unknown>>) {
          teacherNames.set(
            String(t.id),
            String(t.preferred_name ?? '') ||
              [t.first_name, t.last_name].filter(Boolean).join(' ') ||
              String(t.id),
          )
        }
      }
    }

    const presentCounts = new Map<string, number>()
    const registerIds = result.data.map((r) => String(r.id))
    if (registerIds.length > 0) {
      const marks = await listItems<{ register: string | null; present: boolean | null }>(
        event,
        scope,
        'sunday_school_attendance',
        {
          filter: mergeFilters({ register: { _in: registerIds } }, scopeFilter(scope)),
          fields: ['register', 'present'],
          limit: -1,
        },
      ).catch(() => ({
        data: [] as Array<{ register: string | null; present: boolean | null }>,
      }))
      for (const mark of marks.data) {
        if (mark.present === false || !mark.register) continue
        presentCounts.set(
          String(mark.register),
          (presentCounts.get(String(mark.register)) ?? 0) + 1,
        )
      }
    }

    return {
      data: result.data.map((row) => ({
        ...row,
        id: String(row.id),
        present_count: presentCounts.get(String(row.id)) ?? 0,
        class_name: classNames.get(String(row.class)) ?? null,
        teacher_name: row.teacher_person
          ? (teacherNames.get(String(row.teacher_person)) ?? null)
          : null,
        assistant_name: row.teacher_assistant_person
          ? (teacherNames.get(String(row.teacher_assistant_person)) ?? null)
          : null,
      })),
      meta: result.meta,
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
