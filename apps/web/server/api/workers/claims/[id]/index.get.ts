import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { getPortalScope, requireCan } from '../../../../utils/portal'
import { claimPersonName, findClaimCandidates } from '../../../../utils/worker-claims'

/**
 * GET /api/workers/claims/:id — one claim with its person candidates.
 *
 * Candidates are re-derived live (surname + DOB exact pass), so the
 * reviewer always decides on current people rows, not a stale snapshot.
 * Reads ride the admin token after the portal read gate (review precedent);
 * branch scope is enforced in code because the staff Directus policies
 * predate this collection.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'worker_claims', 'read')
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A claim id is required' })

  const token = await directusAdminToken(event)
  const response = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/worker_claims/${id}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,person,surname,date_of_birth,phone,email,branch,headshot_file,status,review_note,reviewed_at,created_at',
      },
    },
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

  const candidates = await findClaimCandidates(
    event,
    token,
    String(claim.surname ?? ''),
    String(claim.date_of_birth ?? ''),
  )

  let linked: Record<string, unknown> | null = null
  if (claim.person) {
    linked = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/people/${claim.person}`,
      {
        accessToken: token,
        query: {
          fields: 'id,first_name,last_name,date_of_birth,phone,email,branch,photo_file',
        },
      },
    )
      .then((row) => row.data)
      .catch(() => null)
  }

  return {
    data: { ...claim, id: String(claim.id) },
    candidates: candidates.map((row) => ({ ...row, display_name: claimPersonName(row) })),
    linked,
  }
})
