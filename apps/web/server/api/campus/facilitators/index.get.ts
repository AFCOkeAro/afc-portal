import { COACHING_FACILITATOR_FIELDS, programmeChildFilter } from '../../../utils/campus'
import {
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
} from '../../../utils/portal'

/**
 * GET /api/campus/facilitators?programme=&call_status=
 *
 * Facilitator registrations (AFC-484, US-C1 AC2). Scope resolves through
 * the parent programme; rows carry no scope columns of their own.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'coaching_facilitators', 'read')

  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }

  const programme = text('programme')
  const callStatus = text('call_status')
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 25))

  const scopeFilter = await programmeChildFilter(event, scope)

  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'coaching_facilitators',
    {
      filter: mergeFilters(
        scopeFilter,
        programme ? { programme: { _eq: programme } } : undefined,
        callStatus ? { call_status: { _eq: callStatus } } : undefined,
      ),
      fields: COACHING_FACILITATOR_FIELDS,
      sort: '-created_at',
      page,
      limit,
    },
  )

  const personIds = [
    ...new Set(
      result.data
        .map((row) => row.person)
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
  const personNames = new Map<string, string>()
  if (personIds.length > 0 && can(scope, 'people', 'read')) {
    const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: { id: { _in: personIds } },
      fields: ['id', 'first_name', 'last_name', 'preferred_name'],
      limit: personIds.length,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const person of people.data) {
      const name =
        String(person.preferred_name ?? '').trim() ||
        [person.first_name, person.last_name].filter(Boolean).join(' ').trim()
      personNames.set(String(person.id), name || 'Unnamed')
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
      person_name: row.person ? (personNames.get(String(row.person)) ?? null) : null,
      programme_name: row.programme
        ? (programmeNames.get(String(row.programme)) ?? null)
        : null,
    })),
    meta: { total: result.meta.total, page, limit },
  }
})
