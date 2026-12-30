import { departmentalReturnFormSchema, toDepartmentalReturnPayload } from '@afc/shared'
import {
  createItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  type PortalScope,
} from '../../../utils/portal'
import { requireActiveCategory, requireFinanceEditor } from '../../../utils/event-access'
import { resolveFinanceActorName } from '../../../utils/finance-actors'

type FinanceEvent = Parameters<typeof requireFinanceEditor>[0]

async function resolveReturnEvent(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
): Promise<{ branch: string | null; zone: string | null }> {
  const eventRow = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'events',
    id,
    { fields: ['id', 'branch'], scope: eventScopeFilter(scope) },
  )
  const branch =
    typeof eventRow.branch === 'string' && eventRow.branch.length > 0
      ? eventRow.branch
      : null
  let zone: string | null = null
  if (branch) {
    const parent = await listItems<Record<string, unknown>>(event, scope, 'branches', {
      filter: { id: { _eq: branch } },
      fields: ['zone'],
      limit: 1,
    })
    const raw = parent.data[0]?.zone
    zone = typeof raw === 'string' && raw.length > 0 ? raw : null
  }
  return { branch, zone }
}

/** POST /api/events/:id/departmental-returns — record a department's return. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  await requireFinanceEditor(
    event,
    scope,
    id,
    'Your role cannot record departmental returns on this event',
  )
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = departmentalReturnFormSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  try {
    const { branch, zone } = await resolveReturnEvent(event, scope, id)
    await requireActiveCategory(event, scope, parsed.data.category_key, 'category_key')
    const transactionByName =
      parsed.data.transaction_by_name ||
      (await resolveFinanceActorName(event, scope.session.user.id, scope.session.user))
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'event_departmental_returns',
      toDepartmentalReturnPayload(parsed.data, {
        event: id,
        branch,
        zone,
        recordedBy: scope.session.user.id,
        transactionByName,
      }),
    )
    return { data: { ...created, id: String(created.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'departmental_return_store', '0301')
  }
})
