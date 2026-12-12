import {
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  throwStoreUnavailable,
} from '../../../utils/portal'

/**
 * GET /api/leadership/appointments?branch=&position=&status=current
 *
 * Welfare/leadership registry read (0146). The visitor officer card reads
 * the current appointments for a branch to show who holds the Welfare
 * office and to manage them inline.
 *
 * Scope (fail-closed): area staff see all; zone staff see their zone's
 * appointments (scope_type zone); branch staff see their branches'
 * (scope_type branch).
 */

interface AppointmentRow {
  id: string | number
  person: string
  status: string
  started_at: string
  ended_at: string | null
  position: string | { key?: string } | null
  scope_type: string
  branch: string | null
  zone: string | null
}

async function personName(
  event: Parameters<typeof listItems>[0],
  scope: Parameters<typeof listItems>[1],
  personId: string,
): Promise<string | null> {
  try {
    const rows = await listItems<{ first_name: string; last_name: string }>(
      event,
      scope,
      'people',
      {
        filter: { id: { _eq: personId } },
        fields: ['first_name', 'last_name'],
        limit: 1,
      },
    )
    const first = rows.data[0]
    if (!first) return null
    return `${first.first_name ?? ''} ${first.last_name ?? ''}`.trim() || null
  } catch {
    return null
  }
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leadership_appointments', 'read')

  const query = getQuery(event)
  const branch =
    typeof query.branch === 'string' && query.branch !== '' ? query.branch : null
  const positionKey =
    typeof query.position === 'string' && query.position !== '' ? query.position : null
  const status =
    typeof query.status === 'string' && query.status !== '' ? query.status : 'current'

  const scopePredicate = scope.isArea
    ? undefined
    : scope.zoneIds.length > 0
      ? { scope_type: { _eq: 'zone' }, zone: { _in: scope.zoneIds } }
      : { scope_type: { _eq: 'branch' }, branch: { _in: scope.branchIds } }

  try {
    const appointments = await listItems<AppointmentRow>(
      event,
      scope,
      'leadership_appointments',
      {
        filter: mergeFilters(
          branch ? { branch: { _eq: branch } } : undefined,
          positionKey ? { position: { key: { _eq: positionKey } } } : undefined,
          { status: { _eq: status } },
          scopePredicate,
        ),
        fields: [
          'id',
          'person',
          'status',
          'started_at',
          'ended_at',
          'position.key',
          'scope_type',
        ],
        sort: 'started_at',
        limit: 200,
      },
    )

    const data = []
    for (const row of appointments.data) {
      const positionKey_ =
        typeof row.position === 'object' && row.position !== null
          ? String(row.position.key ?? '')
          : ''
      data.push({
        id: String(row.id),
        person: String(row.person ?? ''),
        person_name: await personName(event, scope, String(row.person ?? '')),
        position_key: positionKey_,
        status: String(row.status ?? 'current'),
      })
    }
    return { data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'leadership_store', '0146')
  }
})
