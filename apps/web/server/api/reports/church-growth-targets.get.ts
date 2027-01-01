import { can, getPortalScope, requireCan } from '../../utils/portal'
import {
  loadGrowthTargetRowsForScope,
  loadScopeBranchRows,
} from '../../utils/growth-targets'

/** GET /api/reports/church-growth-targets — branch yearly growth targets in scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'growth_targets', 'read')
  const query = getQuery(event)
  const rawYear = Number(query.year)
  const year = Number.isInteger(rawYear) && rawYear >= 2000 ? rawYear : undefined
  try {
    const [targets, branches] = await Promise.all([
      loadGrowthTargetRowsForScope(event, scope, year),
      loadScopeBranchRows(event, scope),
    ])
    return {
      data: targets,
      meta: {
        branches: branches.map((row) => ({ id: row.id, name: row.name })),
        can_manage: can(scope, 'growth_targets', 'update'),
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Growth target storage is temporarily unavailable',
      data: { code: 'growth_target_store_unavailable' },
    })
  }
})
