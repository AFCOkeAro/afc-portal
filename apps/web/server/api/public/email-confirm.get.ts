import { directusFetch } from '../../utils/directus'
import { verifyEmailConfirmToken } from '../../utils/email-confirm'

/**
 * GET /api/public/email-confirm?token= — one-click address check.
 *
 * The welcome email carries a stateless HMAC link (30 days). A valid,
 * unexpired token whose address still matches the record stamps
 * `people.email_verified_at`. A changed address does NOT verify: the
 * owner confirms the new address from a fresh welcome mail instead.
 * Success redirects to the member login with `?verified=1`; every
 * failure is a plain 400 (nothing to enumerate — tokens are random).
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const token = String(getQuery(event).token ?? '')
  const siteUrl = String(
    config.public?.siteUrl ?? config.siteUrl ?? 'https://office.afcokearo.org',
  ).replace(/\/+$/, '')
  const claim = verifyEmailConfirmToken(String(config.sessionSecret ?? ''), token)
  if (!claim) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That confirmation link is invalid or has expired',
      data: { code: 'confirm_invalid' },
    })
  }
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The confirmation service is not configured',
      data: { code: 'confirm_unavailable' },
    })
  }
  const person = await directusFetch<{
    data: { id: string; email: string | null } | null
  }>(event, `/items/people/${claim.personId}`, {
    accessToken: serverToken,
    query: { fields: 'id,email' },
  }).catch(() => null)
  const current = String(person?.data?.email ?? '')
    .toLowerCase()
    .trim()
  if (current === '' || current !== claim.email) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'That address is no longer on the record — confirm the current one from your latest welcome email',
      data: { code: 'confirm_stale' },
    })
  }
  const verifiedAt = new Date().toISOString()
  await directusFetch(event, `/items/people/${claim.personId}`, {
    method: 'PATCH',
    accessToken: serverToken,
    body: { email_verified_at: verifiedAt },
  }).catch(() => null)
  // Keep the login-email verification state in step with the person record:
  // a confirmed welcome-email link is a real email verification, so the next
  // sign-in does not ask for another code for the same address.
  try {
    const users = await directusFetch<{
      data: Array<{ id: string; email: string | null }>
    }>(event, '/users', {
      accessToken: serverToken,
      query: {
        filter: {
          _or: [
            { person: { _eq: claim.personId } },
            { member_person: { _eq: claim.personId } },
          ],
        },
        fields: 'id,email',
        limit: 10,
      },
    })
    const matched = (users.data ?? []).find(
      (row) =>
        String(row.email ?? '')
          .trim()
          .toLowerCase() === claim.email,
    )
    if (matched) {
      await directusFetch(event, `/users/${encodeURIComponent(matched.id)}`, {
        method: 'PATCH',
        accessToken: serverToken,
        body: { email_verified_at: verifiedAt },
      }).catch(() => null)
    }
  } catch {
    // Email confirmation on the person record still succeeded.
  }
  return sendRedirect(event, `${siteUrl}/member/login?verified=1`, 302)
})
