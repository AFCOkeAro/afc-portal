import { directusFetch } from '../../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import {
  loadPurseApprovers,
  loadPurseEntities,
  loadPurseScopeContext,
  purseAccountInScope,
} from '../../../utils/youth-purse'

/** GET /api/youth/purse/approvers?account=<uuid> — eligible Youth Leader/Head approvers for an account. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const query = getQuery(event)
  const accountId = typeof query.account === 'string' ? query.account : ''
  if (!accountId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a purse account',
      data: { code: 'account_required' },
    })
  }
  const token = await initiativeToken(event)
  try {
    const { allowedBranchIds, allowedZoneIds, allowedAreaIds } = await loadPurseEntities(
      event,
      scope,
      token,
    )
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/youth_purse_accounts/${accountId}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    const account = accountRes.data
    if (
      !account ||
      !purseAccountInScope(account, {
        allowedBranchIds,
        allowedZoneIds,
        allowedAreaIds,
      })
    ) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That purse account was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    const ctx = await loadPurseScopeContext(event, token, account)
    return { data: await loadPurseApprovers(event, token, ctx) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_purse', '0210')
  }
})
