import { z } from 'zod'
import { leadershipScopeTypeSchema } from '@afc/shared'
import {
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import {
  loadLeadershipRegistry,
  resolveLeadershipScope,
} from '../../utils/leadership-roles'

const querySchema = z.object({
  scope_type: leadershipScopeTypeSchema,
  scope_id: z.string().uuid('Choose a branch, zone or area'),
})

/**
 * GET /api/leadership/roles?scope_type=branch|zone|area&scope_id=...
 *
 * Configurable leadership roles for one branch/zone/area profile: every active
 * office with its current holder + acting flag, plus the Youth Officials
 * candidates allowed to hold the Youth Leader office at this scope.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) throwValidation(parsed.error)
  const { scope_type, scope_id } = parsed.data

  if (scope_type === 'branch') requireCan(scope, 'branches', 'read')
  else if (scope_type === 'zone') requireCan(scope, 'zones', 'read')
  else requireCan(scope, 'areas', 'read')

  try {
    const placement = await resolveLeadershipScope(event, scope, scope_type, scope_id)
    const data = await loadLeadershipRegistry(event, scope, placement)
    return { data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'leadership_store', '0146')
  }
})
