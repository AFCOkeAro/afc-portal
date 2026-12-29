import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { sendMemberPasswordResetEmail } from './member-mail'
import {
  hashMemberResetToken,
  MEMBER_PASSWORD_RESET_EXPIRY_MINUTES,
  randomMemberResetToken,
} from './member-password-reset'

export interface AccountSetupLinkInput {
  personId?: string | null
  userId?: string | null
  email: string
  firstName: string
  adminToken: string
}

/** Mint a staff set-password token and email the portal reset link. */
export async function sendAccountSetupLink(
  event: H3Event,
  input: AccountSetupLinkInput,
): Promise<void> {
  const config = useRuntimeConfig(event)
  const siteUrl = String(config.siteUrl ?? config.public?.siteUrl ?? '')
    .trim()
    .replace(/\/+$/, '')
  const pepper = String(config.sessionSecret ?? '')
  if (!siteUrl || !pepper) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The set-password mail link is not configured',
      data: { code: 'account_setup_link_unavailable' },
    })
  }
  const personId = input.personId?.trim() || null
  const userId = input.userId?.trim() || null
  if (!personId && !userId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A person or staff account is required for a password link',
    })
  }
  const token = randomMemberResetToken()
  const tokenHash = hashMemberResetToken(token, pepper)
  const requestedAt = new Date()
  const expiresAt = new Date(
    requestedAt.getTime() + MEMBER_PASSWORD_RESET_EXPIRY_MINUTES * 60 * 1000,
  )
  if (personId) {
    await directusFetch<{ data: unknown }>(event, '/items/member_password_reset_tokens', {
      method: 'DELETE',
      accessToken: input.adminToken,
      query: {
        filter: JSON.stringify({
          person: { _eq: personId },
          purpose: { _eq: 'staff' },
        }),
      },
    }).catch(() => null)
  }
  if (userId) {
    await directusFetch<{ data: unknown }>(event, '/items/member_password_reset_tokens', {
      method: 'DELETE',
      accessToken: input.adminToken,
      query: {
        filter: JSON.stringify({
          directus_user: { _eq: userId },
          purpose: { _eq: 'staff' },
        }),
      },
    }).catch(() => null)
  }
  await directusFetch(event, '/items/member_password_reset_tokens', {
    method: 'POST',
    accessToken: input.adminToken,
    body: {
      ...(personId ? { person: personId } : {}),
      ...(userId ? { directus_user: userId } : {}),
      token_hash: tokenHash,
      requested_at: requestedAt.toISOString(),
      expires_at: expiresAt.toISOString(),
      purpose: 'staff',
    },
  })
  await sendMemberPasswordResetEmail(event, {
    to: input.email,
    firstName: input.firstName,
    resetUrl: `${siteUrl}/member/reset?token=${token}&staff=1`,
  })
}
