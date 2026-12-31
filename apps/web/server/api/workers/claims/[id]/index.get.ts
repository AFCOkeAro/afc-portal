import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { getPortalScope, requireCan } from '../../../../utils/portal'
import { claimPersonName, findClaimCandidates } from '../../../../utils/worker-claims'
import {
  credentialStanding,
  fetchWorkerSheetRows,
  workerSheetDisplayName,
  workerSheetRoles,
} from '../../../../utils/worker-sheet'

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
          'id,person,surname,date_of_birth,phone,email,branch,headshot_file,source,sheet_wid,status,review_note,reviewed_at,created_at',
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
    typeof claim.email === 'string' ? claim.email : null,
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

  // Sheet-sourced claims re-resolve live by WID so the reviewer confirms
  // the current register row, not a stale snapshot.
  let sheetMatch: Record<string, unknown> | null = null
  if (
    !claim.person &&
    claim.source === 'sheet' &&
    typeof claim.sheet_wid === 'string' &&
    claim.sheet_wid !== ''
  ) {
    const rows = await fetchWorkerSheetRows().catch(() => [])
    const found = rows.find((row) => row.wid === claim.sheet_wid) ?? null
    if (found) {
      sheetMatch = {
        wid: found.wid,
        display_name: workerSheetDisplayName(found),
        branch: found.branch,
        birthdate: found.birthdate,
        sex: found.sex,
        marital: found.marital,
        phone: found.phone,
        email: found.email,
        occupation: found.occupation,
        next_of_kin: found.nextOfKin,
        nok_phone: found.nokPhone,
        address: found.address,
        roles: workerSheetRoles(found),
        ordained: found.ordained,
        credentials: found.credentials,
        credentials_standing: credentialStanding(found.credentials),
        retired: found.retired,
        status: found.status,
      }
    }
  }

  return {
    data: { ...claim, id: String(claim.id) },
    candidates: candidates.map((row) => ({ ...row, display_name: claimPersonName(row) })),
    linked,
    sheetMatch,
  }
})
