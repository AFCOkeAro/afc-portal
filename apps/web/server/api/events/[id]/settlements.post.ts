import type { H3Event } from 'h3'
import { settlementFormSchema, toSettlementPayload } from '@afc/shared'
import {
  can,
  createItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
  zoneScopeFilter,
  type PortalScope,
} from '../../../utils/portal'
import { collaboratorHasArea, requireActiveCategory } from '../../../utils/event-access'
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

function sumAmounts(rows: Array<Record<string, unknown>>): number {
  return rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0)
}

/**
 * POST /api/events/:id/settlements — retire excess funds back (0169).
 * Append-only. The server recomputes the outstanding excess from the
 * three ledgers (income - expenses - prior settlements, same scope
 * predicate as the reads) and refuses an amount above it with a named
 * field error — the client hint is never the only guard. Amounts fold
 * across currencies exactly like the expense totals do (single-currency
 * events are the norm; the restriction is recorded, not solved here).
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = settlementFormSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)

  try {
    const { scope, branch, zone } = await financeEventScope(event, id)
    if (parsed.data.category_key) {
      await requireActiveCategory(event, scope, parsed.data.category_key, 'category_key')
    }
    const predicate = mergeFilters(
      { event: { _eq: id } },
      scope.isArea
        ? undefined
        : scope.zoneIds.length > 0
          ? zoneScopeFilter(scope)
          : scopeFilter(scope),
    )
    const [income, expenses, settlements] = await Promise.all([
      listItems<Record<string, unknown>>(event, scope, 'event_income', {
        filter: mergeFilters(predicate, { voided_at: { _null: true } }),
        fields: ['amount'],
        limit: -1,
      }),
      listItems<Record<string, unknown>>(event, scope, 'event_expenses', {
        filter: predicate,
        fields: ['amount'],
        limit: -1,
      }),
      listItems<Record<string, unknown>>(event, scope, 'event_settlements', {
        filter: mergeFilters(predicate, { voided_at: { _null: true } }),
        fields: ['amount'],
        limit: -1,
      }),
    ])
    const outstanding =
      sumAmounts(income.data) - sumAmounts(expenses.data) - sumAmounts(settlements.data)
    const amount = Number(parsed.data.amount)
    if (amount > outstanding) {
      throw createError({
        statusCode: 422,
        statusMessage: 'That amount is more than the excess waiting to be retired',
        data: {
          code: 'settlement_exceeds_excess',
          fields: {
            amount:
              outstanding > 0
                ? `Only ${outstanding.toFixed(2)} is waiting to be retired`
                : 'There is no excess to retire yet — income must exceed spend first',
          },
        },
      })
    }
    const transactionByName =
      parsed.data.transaction_by_name ||
      (await resolveFinanceActorName(event, scope.session.user.id, scope.session.user))
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'event_settlements',
      {
        event: id,
        ...toSettlementPayload(parsed.data, {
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
    throwStoreUnavailable(error, 'settlement_store', '0169')
  }
})
