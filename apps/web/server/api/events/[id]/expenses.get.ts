import type { ExpenseRow } from '../../../../types/portal'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  stripHiddenMany,
  throwStoreUnavailable,
  visibleFields,
  zoneScopeFilter,
} from '../../../utils/portal'

const EXPENSE_FIELDS = [
  'id',
  'event',
  'branch',
  'zone',
  'category',
  'category_other_label',
  'amount',
  'currency',
  'funding_source',
  'allocation_id',
  'spent_on',
  'receipt',
  'notes',
  'transaction_by_name',
  'recorded_by',
  'created_at',
]

/**
 * GET /api/events/:id/expenses — scoped expense list (AFC-801, US-E1).
 *
 * The event must be in the caller's scope (fail-closed 404 otherwise); the
 * expense rows are then bounded to that event AND the caller's branch/zone
 * predicate, so a cross-branch expense recorded against a shared event
 * stays out of a narrower session. Amounts follow the §10 matrix through
 * the shared field restriction (`eventExpenses` hides amount/notes from
 * non-finance roles); the branch-admin-own scoping is the query predicate.
 * Totals are folded client-side from this list (no separate endpoint).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_expenses', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  // AFC-801: the list hits the 0044 register. An unreadable store maps to
  // the named error, never a bare 500. Deliberate 4xx (scope 404s) pass
  // through untouched.
  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id', 'branch'],
      scope: eventScopeFilter(scope),
    })

    const result = await listItems<ExpenseRow>(event, scope, 'event_expenses', {
      filter: mergeFilters(
        { event: { _eq: id } },
        scope.isArea
          ? undefined
          : scope.zoneIds.length > 0
            ? zoneScopeFilter(scope)
            : scopeFilter(scope),
      ),
      fields: visibleFields(scope, 'event_expenses', EXPENSE_FIELDS),
      sort: 'spent_on,created_at',
      limit: -1,
    })

    const rows = stripHiddenMany(
      scope,
      'event_expenses',
      result.data as unknown as Record<string, unknown>[],
    ).map((row) => ({
      ...row,
      id: String(row.id),
    }))

    const typedRows = rows as unknown as Array<Record<string, unknown>>

    // Submitter display names (Dec 2026): recorded_by is a Directus user
    // id; resolve first/last name (email fallback) so the spend list can
    // show who submitted each expense. Fail-soft: unresolved ids keep
    // recorded_by_name null and the column renders an em dash.
    const submitterIds = [
      ...new Set(
        typedRows
          .map((row) => row.recorded_by as string | null | undefined)
          .filter(
            (value): value is string => typeof value === 'string' && value.length > 0,
          ),
      ),
    ]
    if (submitterIds.length > 0) {
      try {
        const adminToken = await directusAdminToken(event)
        const users = await directusFetch<{
          data: Array<{
            id: string
            first_name: string | null
            last_name: string | null
            email: string | null
          }>
        }>(event, '/users', {
          accessToken: adminToken,
          query: {
            filter: { id: { _in: submitterIds } },
            fields: 'id,first_name,last_name,email',
            limit: submitterIds.length,
          },
        })
        const names = new Map<string, string>()
        for (const user of users.data ?? []) {
          const full = `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim()
          names.set(
            String(user.id),
            full || (user.email ? (user.email.split('@')[0] ?? '') : ''),
          )
        }
        for (const row of typedRows) {
          const key = row.recorded_by as string | null | undefined
          row.recorded_by_name = key ? (names.get(key) ?? null) : null
        }
      } catch {
        // Names are a readability aid; rows still return without them.
      }
    }

    return { data: rows }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'expense_store', '0044')
  }
})
