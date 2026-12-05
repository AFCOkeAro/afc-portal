import { randomBytes } from 'node:crypto'
import { workerClaimReviewSchema } from '@afc/shared'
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
        fields: 'id,person,surname,date_of_birth,phone,email,branch,headshot_file,status',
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
  if (!personId) {
    const candidates = await findClaimCandidates(
      event,
      token,
      String(claim.surname ?? ''),
      String(claim.date_of_birth ?? ''),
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

  let userCreated = false
  let accountExists = false
  let loginEmailSent: boolean | null = null
  const claimEmail =
    typeof claim.email === 'string' ? claim.email.trim().toLowerCase() : ''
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
