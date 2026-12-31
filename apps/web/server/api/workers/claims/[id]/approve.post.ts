import { randomBytes } from 'node:crypto'
import { toPostgresTextArray, workerClaimReviewSchema } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { getPortalScope, requireCan } from '../../../../utils/portal'
import { sendMemberPasswordResetEmail } from '../../../../utils/member-mail'
import {
  MEMBER_NO_ACCESS_ROLE,
  hashMemberResetToken,
  randomMemberResetToken,
  MEMBER_PASSWORD_RESET_EXPIRY_MINUTES,
} from '../../../../utils/member-password-reset'
import { claimPersonName, findClaimCandidates } from '../../../../utils/worker-claims'
import {
  fetchWorkerSheetRows,
  normalizeSheetEmail,
  normalizeSheetPhone,
  sheetMaritalToStatus,
  sheetSexToGender,
  workerSheetRoles,
  type WorkerSheetRow,
} from '../../../../utils/worker-sheet'

/**
 * POST /api/workers/claims/:id/approve — manual approval by a role-holder.
 *
 * Resolution: the claim's stored person, else an explicit `person_id` (used
 * when the claim matched zero or several people), else re-derived single
 * match. Without exactly one person the route refuses with `need_person`
 * instead of linking the wrong record.
 *
 * Effects, all best-effort-safe: the claim flips to approved with reviewer
 * + timestamp; the headshot becomes the person's photo when they have
 * none; a worker WITH an email and no account gets a member login plus a
 * set-password link (same 60-minute HMAC token as the member reset flow);
 * a worker WITHOUT an email is approved with no login — portal sign-in
 * needs an email, so their record is confirmed and their photo stored.
 * Sheet-sourced approvals import the register row first (stamping
 * hq_worker_id, the reserved HQ join key) and mirror the outcome back
 * into the sheet when credentials are configured.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'worker_claims', 'update')
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A claim id is required' })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = workerClaimReviewSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted fields and submit again',
      data: { code: 'invalid_review' },
    })
  }

  const token = await directusAdminToken(event)
  const response = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/worker_claims/${id}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,person,surname,date_of_birth,phone,email,branch,headshot_file,source,sheet_wid,status',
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
  if (claim.status !== 'pending') {
    throw createError({
      statusCode: 409,
      statusMessage: `That claim is already ${String(claim.status)}`,
      data: { code: 'claim_not_pending' },
    })
  }

  let personId = typeof claim.person === 'string' ? claim.person : null
  if (!personId && parsed.data.person_id) personId = parsed.data.person_id
  const claimEmail =
    typeof claim.email === 'string' ? claim.email.trim().toLowerCase() : ''
  const claimPhone = typeof claim.phone === 'string' ? claim.phone.trim() : ''
  let sheetRow: WorkerSheetRow | null = null
  if (!personId && typeof claim.sheet_wid === 'string' && claim.sheet_wid !== '') {
    const sheetWid = claim.sheet_wid
    const rows = await fetchWorkerSheetRows().catch(() => [])
    sheetRow = rows.find((row) => row.wid === sheetWid) ?? null
    if (!sheetRow) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'The register row for this claim is gone — match the worker manually',
        data: { code: 'sheet_row_missing' },
      })
    }
    // Import the register row into people first; everything downstream
    // (headshot, login, no-requeue) then works exactly like a people match.
    // Worker-supplied contact details win over the register copy.
    const firstName = sheetRow.firstName.trim()
    if (!firstName) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'The register row has no first name — create the person record manually first',
        data: { code: 'sheet_row_incomplete' },
      })
    }
    const sheetEmail = normalizeSheetEmail(sheetRow.email)
    const sheetPhone = normalizeSheetPhone(sheetRow.phone)
    const gender = sheetSexToGender(sheetRow.sex)
    const maritalStatus = sheetMaritalToStatus(sheetRow.marital)
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/people',
      {
        method: 'POST',
        accessToken: token,
        body: {
          first_name: firstName,
          last_name: String(claim.surname ?? '').trim() || sheetRow.surname,
          other_names: sheetRow.otherName || null,
          ...(gender ? { gender } : {}),
          date_of_birth: String(claim.date_of_birth ?? sheetRow.birthdate),
          phone: claimPhone || sheetPhone || null,
          email: claimEmail || sheetEmail || null,
          branch: claim.branch,
          occupation: sheetRow.occupation || null,
          address: sheetRow.address || null,
          ...(maritalStatus ? { marital_status: maritalStatus } : {}),
          membership_status: 'member',
          member_origin: 'member',
          person_type: 'member',
          // HQ portal worker id (sheet WID) — the reserved join key for the
          // future HQ integration. Unique: a collision fails loudly here
          // instead of linking the wrong record.
          hq_worker_id: sheetRow.wid || null,
        },
      },
    ).catch(() => null)
    if (created?.data?.id) {
      personId = String(created.data.id)
    } else {
      // A simultaneous approval may have imported the same sheet row first:
      // link the existing record instead of failing on the unique WID.
      const raced = await directusFetch<{
        data: Array<{ id: string; status: string | null }>
      }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: { hq_worker_id: { _eq: sheetWid } },
          fields: 'id,status',
          limit: 1,
        },
      }).catch(() => null)
      const winner = raced?.data?.[0] ?? null
      if (!winner) {
        throw createError({
          statusCode: 502,
          statusMessage:
            'The worker record could not be created — fix the details and retry',
          data: { code: 'person_create_failed' },
        })
      }
      if (String(winner.status ?? '') !== 'active') {
        throw createError({
          statusCode: 409,
          statusMessage:
            'That worker record exists but is archived — restore it instead of claiming again',
          data: { code: 'person_archived' },
        })
      }
      personId = String(winner.id)
    }
  }
  if (!personId) {
    const candidates = await findClaimCandidates(
      event,
      token,
      String(claim.surname ?? ''),
      String(claim.date_of_birth ?? ''),
      claimEmail || null,
    )
    if (candidates.length === 1) personId = candidates[0]!.id
  }
  if (!personId) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Pick the matching worker record before approving',
      data: { code: 'need_person' },
    })
  }

  const person = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: token,
      query: { fields: 'id,first_name,last_name,email,phone,photo_file,branch' },
    },
  )
    .then((row) => row.data)
    .catch(() => null)
  if (!person) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That worker record was not found',
      data: { code: 'person_not_found' },
    })
  }

  // Stamp the register offices (role + appointment year, migration 0136).
  // One PATCH covers all three resolution paths (fresh import, raced
  // winner, candidate match); a role-less sheet row clears nothing and
  // overwrites nothing, so re-approvals stay idempotent.
  const registerRoles = sheetRow ? workerSheetRoles(sheetRow) : []
  if (registerRoles.length > 0) {
    await directusFetch(event, `/items/people/${personId}`, {
      method: 'PATCH',
      accessToken: token,
      body: { worker_roles: toPostgresTextArray(registerRoles) },
    }).catch(() => null)
  }

  let userCreated = false
  let accountExists = false
  let loginEmailSent: boolean | null = null
  const activeUser = await directusFetch<{
    data: Array<{
      id: string
      role: string | null
      staff_role: string | null
      person: string | null
    }>
  }>(event, '/users', {
    accessToken: token,
    query: {
      filter: JSON.stringify({
        _or: [
          { person: { _eq: personId } },
          { member_person: { _eq: personId } },
          ...(claimEmail !== '' ? [{ email: { _eq: claimEmail } }] : []),
        ],
      }),
      fields: 'id,role,staff_role,person',
      limit: 5,
    },
  }).catch(() => null)
  const linkedToPerson = (activeUser?.data ?? []).some(
    (row) => String(row.person ?? '') === personId,
  )
  const staffCollision = (activeUser?.data ?? []).some(
    (row) =>
      String(row.staff_role ?? 'none') !== 'none' ||
      String(row.role ?? '') !== MEMBER_NO_ACCESS_ROLE,
  )
  const emailTakenByOther =
    claimEmail !== '' &&
    (activeUser?.data ?? []).some((row) => String(row.person ?? '') !== personId)
  if (staffCollision) {
    throw createError({
      statusCode: 409,
      statusMessage:
        'This record or email already belongs to a staff account. Contact the church office to finish the claim.',
      data: { code: 'account_exists_contact_office' },
    })
  }
  if (linkedToPerson) {
    // A member login is already linked: approve without minting another.
    // The worker signs in (or resets the password) and never re-queues —
    // new claims for a linked person are refused at submit time.
    accountExists = true
  } else if (emailTakenByOther) {
    throw createError({
      statusCode: 409,
      statusMessage:
        'This email already belongs to another account. Contact the church office to finish the claim.',
      data: { code: 'account_exists_contact_office' },
    })
  } else if (claimEmail !== '') {
    await directusFetch(event, '/users', {
      method: 'POST',
      accessToken: token,
      body: {
        email: claimEmail,
        password: randomBytes(24).toString('base64url'),
        first_name:
          person.first_name ??
          claimPersonName({ first_name: null, last_name: String(claim.surname ?? '') }),
        last_name: person.last_name ?? '',
        role: MEMBER_NO_ACCESS_ROLE,
        staff_role: 'none',
        person: personId,
        status: 'active',
        email_notifications: true,
      },
    })
    userCreated = true
    // Same set-password link as the member reset flow: one live token,
    // HMAC-stored, 60 minutes. Best-effort — the approval stands even if
    // the mail fails; the reviewer sees `login_email_sent: false`.
    try {
      const config = useRuntimeConfig(event)
      const siteUrl = String(config.public?.siteUrl ?? config.siteUrl ?? '')
      await directusFetch(event, '/items/member_password_reset_tokens', {
        method: 'DELETE',
        accessToken: token,
        query: { filter: JSON.stringify({ person: { _eq: personId } }) },
      }).catch(() => null)
      const resetToken = randomMemberResetToken()
      const requestedAt = new Date()
      await directusFetch(event, '/items/member_password_reset_tokens', {
        method: 'POST',
        accessToken: token,
        body: {
          person: personId,
          token_hash: hashMemberResetToken(
            resetToken,
            String(config.sessionSecret ?? ''),
          ),
          requested_at: requestedAt.toISOString(),
          expires_at: new Date(
            requestedAt.getTime() + MEMBER_PASSWORD_RESET_EXPIRY_MINUTES * 60 * 1000,
          ).toISOString(),
        },
      })
      await sendMemberPasswordResetEmail(event, {
        to: claimEmail,
        firstName: String(person.first_name ?? ''),
        resetUrl: `${siteUrl}/member/reset?token=${resetToken}`,
      })
      loginEmailSent = true
    } catch {
      loginEmailSent = false
    }
  }

  // The headshot becomes the portrait when the person has none — never
  // overwrites an existing photo.
  const headshot = typeof claim.headshot_file === 'string' ? claim.headshot_file : ''
  if (headshot !== '' && !person.photo_file) {
    await directusFetch(event, `/items/people/${personId}`, {
      method: 'PATCH',
      accessToken: token,
      body: { photo_file: headshot },
    }).catch(() => null)
  }

  const reviewer = scope.session.user.id
  await directusFetch(event, `/items/worker_claims/${id}`, {
    method: 'PATCH',
    accessToken: token,
    body: {
      person: personId,
      status: 'approved',
      reviewed_by: reviewer,
      reviewed_at: new Date().toISOString(),
    },
  })

  return {
    data: {
      id: String(id),
      status: 'approved' as const,
      person: personId,
      user_created: userCreated,
      account_exists: accountExists,
      login_email_sent: loginEmailSent,
    },
  }
})
