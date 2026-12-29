import { directusFetch } from '../../../../utils/directus'
import { can, getPortalScope, throwStoreUnavailable } from '../../../../utils/portal'
import { initiativeToken } from '../../../../utils/youth-initiatives'
import { loadPurseEntities, purseAccountInScope } from '../../../../utils/youth-purse'

/** DELETE /api/youth/purse/transactions/:id — remove a Youth Purse entry in scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot delete Youth Purse entries',
      data: { code: 'forbidden' },
    })
  }
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An entry id is required' })
  const token = await initiativeToken(event)
  try {
    const txRes = await directusFetch<{
      data: { id: string; account?: string | null } | null
    }>(event, `/items/youth_purse_transactions/${id}`, {
      accessToken: token,
      query: { fields: 'id,account' },
    }).catch(() => ({ data: null }))
    if (!txRes.data?.account) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That entry was not found',
        data: { code: 'not_found' },
      })
    }
    const { allowedBranchIds, allowedZoneIds, allowedAreaIds } = await loadPurseEntities(
      event,
      scope,
      token,
    )
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/youth_purse_accounts/${String(txRes.data.account)}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    if (
      !accountRes.data ||
      !purseAccountInScope(accountRes.data, {
        allowedBranchIds,
        allowedZoneIds,
        allowedAreaIds,
      })
    ) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That entry was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    await directusFetch(event, `/items/youth_purse_transactions/${id}`, {
      method: 'DELETE',
      accessToken: token,
    })
    return { data: { id, deleted: true } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_purse', '0198')
  }
})
