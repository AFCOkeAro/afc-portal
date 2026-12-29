/* eslint-disable @typescript-eslint/no-explicit-any */
import { directusBaseUrl, directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../../utils/portal'
import { initiativeToken } from '../../../../utils/youth-initiatives'
import { loadPurseEntities, purseAccountInScope } from '../../../../utils/youth-purse'

/** GET /api/youth/purse/transactions/receipt?file=<uuid> — stream a purse receipt in scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const file = String(getQuery(event).file ?? '')
  if (!file) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A file id is required',
      data: { code: 'validation_error', fields: { file: 'Pick a receipt' } },
    })
  }
  const token = await initiativeToken(event)
  const { allowedBranchIds, allowedZoneIds, allowedAreaIds } = await loadPurseEntities(
    event,
    scope,
    token,
  )
  const txRes = await directusFetch<{ data: Array<{ account?: string | null }> }>(
    event,
    '/items/youth_purse_transactions',
    {
      accessToken: token,
      query: {
        filter: { receipt_file: { _eq: file } },
        fields: 'account',
        limit: 20,
      },
    },
  ).catch(() => ({ data: [] }))
  let found = false
  for (const row of txRes.data ?? []) {
    if (!row.account) continue
    const accountRes = await directusFetch<{ data: Record<string, unknown> | null }>(
      event,
      `/items/youth_purse_accounts/${String(row.account)}`,
      { accessToken: token, query: { fields: '*' } },
    ).catch(() => ({ data: null }))
    if (
      accountRes.data &&
      purseAccountInScope(accountRes.data, {
        allowedBranchIds,
        allowedZoneIds,
        allowedAreaIds,
      })
    ) {
      found = true
      break
    }
  }
  if (!found) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That receipt was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  const adminToken = await directusAdminToken(event)
  const headers = { Authorization: `Bearer ${adminToken}` }
  let meta: { data: { type?: string; filename_download?: string } }
  try {
    meta = await ($fetch as any)(`${directusBaseUrl(event)}/files/${file}`, {
      query: { fields: 'id,type,filename_download' },
      headers,
    })
  } catch {
    throw createError({
      statusCode: 404,
      statusMessage: 'That receipt was not found',
      data: { code: 'not_found' },
    })
  }
  const mime = String(meta.data?.type ?? 'application/octet-stream')
  const name = String(meta.data?.filename_download ?? 'receipt')
  try {
    const bytes = await ($fetch as any)(`${directusBaseUrl(event)}/assets/${file}`, {
      headers,
      responseType: 'arrayBuffer',
    })
    setResponseHeaders(event, {
      'content-type': mime,
      'content-disposition': `inline; filename="${name.replace(/"/g, '')}"`,
      'cache-control': 'private, max-age=3600',
    })
    return Buffer.from(bytes)
  } catch (error) {
    throwStoreUnavailable(error, 'youth purse receipt store', '0199')
    throw error
  }
})
