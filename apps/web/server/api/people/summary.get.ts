import { collectPeopleSummary } from '../../utils/people-summary'
import { getPortalScope, listItems, requireCan } from '../../utils/portal'

/**
 * People dashboard summary (AFC-576).
 *
 * GET /api/people/summary — permission-scoped like the list route: staff
 * session, `people` read grant, caller branches only (scopeFilter). The
 * household/zone side additionally needs the `households` read grant; when
 * the caller lacks it the people figures still hold and `households_visible`
 * is false with empty household figures (fail-closed, never foreign rows).
 *
 * Aggregates only — no DOB, address, or names in the payload. Gender is
 * male/female with `not_recorded` as a data-quality footnote (the model
 * default is `unspecified`; no further categories are invented).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'read')

  // Optional scope filter (people dashboard ScopeFilter, board request Dec
  // 2026): comma-separated branch ids. Fail-closed like the list route —
  // any id outside the caller's branches is a 403; area staff may pass any.
  const raw = getQuery(event)
  const requested = typeof raw.branches === 'string' ? raw.branches : ''
  let branchIds: string[] | undefined
  if (requested.trim() !== '') {
    const ids = requested
      .split(',')
      .map((id) => id.trim())
      .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
    if (!scope.isArea) {
      const allowed = new Set(scope.branchIds)
      if (ids.some((id) => !allowed.has(id))) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your scope',
          data: { code: 'branch_out_of_scope' },
        })
      }
    }
    branchIds = ids
  }

  // BSC picks (people dashboard ScopeFilter): people in the selected
  // centres, validated to centres inside the caller's branches (fail-closed).
  const rawBscs = typeof raw.bscs === 'string' ? raw.bscs : ''
  let bscIds: string[] | undefined
  if (rawBscs.trim() !== '') {
    const ids = rawBscs
      .split(',')
      .map((id) => id.trim())
      .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
    if (ids.length > 0) {
      const allowed = await listItems<{ id: string | number; parent_branch: string }>(
        event,
        scope,
        'bible_study_centres',
        {
          filter: { id: { _in: ids } },
          fields: ['id', 'parent_branch'],
          limit: -1,
        },
      )
      bscIds = allowed.data
        .map((row) => String(row.id))
        .filter((id) => {
          const row = allowed.data.find((r) => String(r.id) === id)
          return (
            scope.isArea ||
            (row !== undefined && scope.branchIds.includes(String(row.parent_branch)))
          )
        })
      if (bscIds.length !== ids.length) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That centre is outside your scope',
          data: { code: 'bsc_out_of_scope' },
        })
      }
    }
  }

  const summary = await collectPeopleSummary(event, scope, branchIds, bscIds)
  return { data: summary }
})
