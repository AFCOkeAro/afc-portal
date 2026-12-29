import { COACHING_TIMETABLE_FIELDS, programmeChildFilter } from '../../../utils/campus'
import {
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
} from '../../../utils/portal'

/**
 * GET /api/campus/timetable?programme=&day_of_week=
 *
 * Coaching timetable slots (AFC-484, US-C1 AC3). Slots carry no scope
 * columns of their own: visibility resolves through the parent programme
 * (area-wide programmes are visible to every scoped session). A programme
 * filter outside the caller's visible set returns empty, never foreign rows.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'coaching_timetable', 'read')

  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }

  const programme = text('programme')
  const day = text('day_of_week')
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 50))

  const scopeFilter = await programmeChildFilter(event, scope)

  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'coaching_timetable',
    {
      filter: mergeFilters(
        scopeFilter,
        programme ? { programme: { _eq: programme } } : undefined,
        day ? { day_of_week: { _eq: day } } : undefined,
      ),
      fields: COACHING_TIMETABLE_FIELDS,
      sort: 'day_of_week,start_time',
      page,
      limit,
    },
  )

  const facilitatorIds = [
    ...new Set(
      result.data
        .map((row) => row.facilitator)
        .filter((v): v is string => typeof v === 'string' && v.length > 0),
    ),
  ]
  const programmeIds = [
    ...new Set(
      result.data
        .map((row) => row.programme)
        .filter((v): v is string => typeof v === 'string' && v.length > 0),
    ),
  ]
  const facilitatorNames = new Map<string, string>()
  if (facilitatorIds.length > 0 && can(scope, 'people', 'read')) {
    const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: { id: { _in: facilitatorIds } },
      fields: ['id', 'first_name', 'last_name', 'preferred_name'],
      limit: facilitatorIds.length,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const person of people.data) {
      const name =
        String(person.preferred_name ?? '').trim() ||
        [person.first_name, person.last_name].filter(Boolean).join(' ').trim()
      facilitatorNames.set(String(person.id), name || 'Unnamed')
    }
  }
  const programmeNames = new Map<string, string>()
  if (programmeIds.length > 0 && can(scope, 'coaching_programmes', 'read')) {
    const programmes = await listItems<Record<string, unknown>>(
      event,
      scope,
      'coaching_programmes',
      {
        filter: { id: { _in: programmeIds } },
        fields: ['id', 'name'],
        limit: programmeIds.length,
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const programme of programmes.data) {
      programmeNames.set(String(programme.id), String(programme.name ?? ''))
    }
  }
  return {
    data: result.data.map((row) => ({
      ...row,
      facilitator_name: row.facilitator
        ? (facilitatorNames.get(String(row.facilitator)) ?? null)
        : null,
      programme_name: row.programme
        ? (programmeNames.get(String(row.programme)) ?? null)
        : null,
    })),
    meta: { total: result.meta.total, page, limit },
  }
})
