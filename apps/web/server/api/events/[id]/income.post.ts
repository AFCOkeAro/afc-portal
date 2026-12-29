import type { H3Event } from 'h3'
import { incomeFormSchema, toIncomePayload } from '@afc/shared'
import {
  can,
  createItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  type PortalScope,
} from '../../../utils/portal'
import { collaboratorHasArea } from '../../../utils/event-access'
import { resolveFinanceActorName } from '../../../utils/finance-actors'

/** Finance gate + event scope denorm, mirroring expenses.post.ts: either
 *  events:update or event_expenses:create (or a budget collaborator)
 *  opens the path; branch comes from the event, zone from its branch. */
async function financeEventScope(
  event: H3Event,
  id: string,
): Promise<{ scope: PortalScope; branch: string | null; zone: string | null }> {
  const scope = await getPortalScope(event)
  const collaboratorOk = await collaboratorHasArea(event, scope, id, 'budget')
  if (!can(scope, 'events', 'update') && !can(scope, 'event_expenses', 'create')) {
    if (!collaboratorOk) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot record programme finance on this event',
        data: { code: 'forbidden' },
      })
    }
  }
  const eventRow = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'events',
    id,
    {
      fields: ['id', 'branch'],
      scope: eventScopeFilter(scope),
    },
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
  return { scope, branch, zone }
}

/**
 * POST /api/events/:id/income — record money received for an event (0169).
 * Append-only, same finance gate and denorm as expenses.post.ts.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = incomeFormSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)

  try {
    const { scope, branch, zone } = await financeEventScope(event, id)
    const transactionByName =
      parsed.data.transaction_by_name ||
      (await resolveFinanceActorName(event, scope.session.user.id, scope.session.user))
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'event_income',
      {
        event: id,
        ...toIncomePayload(parsed.data, {
          branch,
          zone,
          recordedBy: scope.session.user.id,
          transactionByName,
        }),
      },
    )
    return { data: { ...created, id: String(created.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'income_store', '0169')
  }
})
