import { workerClaimRejectSchema } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { getPortalScope, requireCan } from '../../../../utils/portal'
import { recordSheetClaimStatus } from '../../../../utils/worker-sheet-write'

/**
 * POST /api/workers/claims/:id/reject — manual rejection with a reason.
 *
 * Pending claims only; the reason is stored on the row so a later claim or
 * a desk conversation can address it. Scope-enforced like every other
 * review route (area sees all, others only their own branches).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'worker_claims', 'update')
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A claim id is required' })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = workerClaimRejectSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Give a reason for the rejection',
      data: { code: 'invalid_review', fields: { reason: 'Give a reason' } },
    })
  }

  const token = await directusAdminToken(event)
  const response = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/worker_claims/${id}`,
    { accessToken: token, query: { fields: 'id,branch,status,source,sheet_wid' } },
  ).catch(() => null)
  const claim = response?.data ?? null
  if (!claim) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That claim was not found',
      data: { code: 'not_found' },
    })
  }
  if (!scope.isArea) {
    const branch = typeof claim.branch === 'string' ? claim.branch : null
    if (!branch || !scope.branchIds.includes(branch)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That claim was not found',
        data: { code: 'not_found' },
      })
    }
  }
  if (claim.status !== 'pending') {
    throw createError({
      statusCode: 409,
      statusMessage: `That claim is already ${String(claim.status)}`,
      data: { code: 'claim_not_pending' },
    })
  }

  await directusFetch(event, `/items/worker_claims/${id}`, {
    method: 'PATCH',
    accessToken: token,
    body: {
      status: 'rejected',
      review_note: parsed.data.reason,
      reviewed_by: scope.session.user.id,
      reviewed_at: new Date().toISOString(),
    },
  })

  // Mirror the outcome into the register. Best-effort — the rejection stands
  // with or without it.
  if (
    claim.source === 'sheet' &&
    typeof claim.sheet_wid === 'string' &&
    claim.sheet_wid !== ''
  ) {
    await recordSheetClaimStatus(event, {
      wid: claim.sheet_wid,
      status: 'rejected',
    }).catch(() => null)
  }

  return { data: { id: String(id), status: 'rejected' as const } }
})
