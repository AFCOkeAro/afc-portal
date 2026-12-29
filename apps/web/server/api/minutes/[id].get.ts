import {
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  scopeFilter,
} from '../../utils/portal'
import { logScopedQuery } from '../../utils/office'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'office_minutes', 'read')

  const id = String(getRouterParam(event, 'id'))
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That record was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  let row: Record<string, unknown>
  try {
    row = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'office_minutes',
      id,
      {
        scope: scopeFilter(scope),
      },
    )
  } catch (cause) {
    // Creator self-read (AFC minutes UX): the author of a minute reads
    // their own row even outside their current branch scope. The lookup
    // still requires the row's creator to be the session user — nothing
    // else widens. Super admin is unscoped upstream by design.
    if ((cause as { statusCode?: number })?.statusCode !== 404) throw cause
    const own = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'office_minutes',
      id,
      {
        scope: {
          created_by: { _eq: scope.session.user.id },
        } as never,
      },
    ).catch(() => null)
    if (!own) throw cause
    logScopedQuery(scope, 'minutes.creator_self_read', { id })
    row = own
  }
  const attendees = await listItems<Record<string, unknown>>(
    event,
    scope,
    'minutes_attendees',
    {
      filter: { minute: { _eq: id } },
      limit: 200,
    },
  )
  const trail = await listItems<Record<string, unknown>>(
    event,
    scope,
    'office_minute_events',
    {
      filter: { minute: { _eq: id } },
      sort: 'created_at',
      limit: 100,
    },
  )
  return { data: row, attendees: attendees.data, audit: trail.data }
})
