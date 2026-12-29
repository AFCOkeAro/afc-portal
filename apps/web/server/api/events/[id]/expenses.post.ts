import { expenseFormSchema, toExpensePayload } from '@afc/shared'
import {
  can,
  createItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'
import { collaboratorHasArea } from '../../../utils/event-access'
import { resolveFinanceActorName } from '../../../utils/finance-actors'

/**
 * POST /api/events/:id/expenses — record spend against an event (AFC-801).
 *
 * Either grant opens the path (AFC-801 contract): `events` update (the
 * programme owner correcting their own books) OR `event_expenses` create
 * (the finance recorder). The event must be in scope either way; the
 * branch/zone denorm is stamped from the parent event at write time, never
 * taken from the client, and `recorded_by` is the server session user.
 * Append-only: there is no PUT/PATCH/DELETE on this collection.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const collaboratorEvent = getRouterParam(event, 'id')
  const collaboratorOk = collaboratorEvent
    ? await collaboratorHasArea(event, scope, collaboratorEvent, 'budget')
    : false
  if (!can(scope, 'events', 'update') && !can(scope, 'event_expenses', 'create')) {
    if (!collaboratorOk)
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot record expenses on this event',
        data: { code: 'forbidden' },
      })
  }

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = expenseFormSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)

  // AFC-801: the scope-gate, the denorm lookups and the create below hit the
  // 0021 event register and the 0044 expense register. An unreadable store
  // maps to the named error, never a bare 500; deliberate 4xx (scope 404s,
  // validation) passes through untouched.
  try {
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

    // AFC-825: category is register-backed (expense_categories). The
    // schema accepts any well-formed key; existence + active state are
    // enforced here with field errors, never a bare 500.
    const kinds = await listItems<{ key: string; active: boolean }>(
      event,
      scope,
      'expense_categories',
      {
        filter: { key: { _eq: parsed.data.category } },
        fields: ['key', 'active'],
        limit: 1,
      },
    )
    const kind = kinds.data[0]
    if (!kind) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That expense category is not on record',
        data: {
          code: 'unknown_category',
          fields: { category: 'Pick a listed category' },
        },
      })
    }
    if (!kind.active) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That expense category is retired',
        data: {
          code: 'category_inactive',
          fields: { category: 'Pick an active category' },
        },
      })
    }

    // 0170: a spend drawing against a fund allocation must fit the
    // allocation's remaining balance (allocated - already drawn).
    if (parsed.data.allocation_id) {
      const allocations = await listItems<Record<string, unknown>>(
        event,
        scope,
        'event_fund_allocations',
        {
          filter: {
            _and: [{ id: { _eq: parsed.data.allocation_id } }, { event: { _eq: id } }],
          },
          fields: ['id', 'amount'],
          limit: 1,
        },
      )
      const allocation = allocations.data[0]
      if (!allocation) {
        throw createError({
          statusCode: 400,
          statusMessage: 'That fund allocation is not on record for this event',
          data: {
            code: 'unknown_allocation',
            fields: { allocation_id: 'Pick a fund allocation for this event' },
          },
        })
      }
      const drawn = await listItems<Record<string, unknown>>(
        event,
        scope,
        'event_expenses',
        {
          filter: { allocation_id: { _eq: parsed.data.allocation_id } },
          fields: ['amount'],
          limit: -1,
        },
      )
      const alreadyDrawn = drawn.data.reduce(
        (sum: number, row: Record<string, unknown>) => sum + Number(row.amount ?? 0),
        0,
      )
      const remaining = Number(allocation.amount ?? 0) - alreadyDrawn
      if (Number(parsed.data.amount) > remaining) {
        throw createError({
          statusCode: 422,
          statusMessage: 'That spend is more than the allocation has left',
          data: {
            code: 'allocation_exceeded',
            fields: {
              amount:
                remaining > 0
                  ? `Only ${remaining.toFixed(2)} is left on this allocation`
                  : 'This allocation is fully drawn — release more funds or record general spend',
            },
          },
        })
      }
    }

    const transactionByName =
      parsed.data.transaction_by_name ||
      (await resolveFinanceActorName(event, scope.session.user.id, scope.session.user))
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'event_expenses',
      {
        ...toExpensePayload(parsed.data, {
          branch,
          zone,
          recordedBy: scope.session.user.id,
          transactionByName,
        }),
        event: id,
      },
    )

    return { data: { ...created, id: String(created.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'expense_store', '0044')
  }
})
