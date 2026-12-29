import { createHash } from 'node:crypto'
import {
  MEMBER_PASSWORD_RESET_UNAVAILABLE,
  normalizeMemberEmail,
} from '../../../utils/member-password-reset'
import { memberMailTransportConfigured } from '../../../utils/member-mail'
import {
  checkPublicRateLimit,
  resolveRateLimitKey,
} from '../../../utils/public-rate-limit'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import { sendAccountSetupLink } from '../../../utils/account-setup-link'

const STAFF_RESET_ACK =
  'If this email belongs to a staff account you will receive a password reset link shortly'

/**
 * POST /api/auth/staff-password/request — staff forgot-password request.
 * Enumeration-resistant ack; minted tokens carry purpose=staff so the reset
 * route lets staff accounts set a new password (public member requests keep
 * the staff-collision refusal).
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  const siteUrl = String(config.siteUrl ?? '').replace(/\/+$/, '')
  const pepper = String(config.sessionSecret ?? '')
  if (!serverToken || !memberMailTransportConfigured() || !siteUrl || !pepper) {
    throw createError({
      statusCode: 503,
      statusMessage: MEMBER_PASSWORD_RESET_UNAVAILABLE,
      data: { code: 'member_reset_unavailable' },
    })
  }
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const email = normalizeMemberEmail(body.email)
  if (!email || !email.includes('@') || email.length > 255) {
    return { message: STAFF_RESET_ACK }
  }
  const ipKey = resolveRateLimitKey(
    event.node.req.headers as Record<string, string | string[] | undefined>,
    event.node.req.socket?.remoteAddress,
    'staff-reset-ip',
  )
  const emailKey = `staff-reset-email:${createHash('sha256').update(email).digest('hex')}`
  const ipLimit = checkPublicRateLimit(ipKey)
  const emailLimit = checkPublicRateLimit(emailKey)
  if (!ipLimit.allowed || !emailLimit.allowed) return { message: STAFF_RESET_ACK }

  interface UserRow {
    id: string
    email: string | null
    first_name: string | null
    last_name: string | null
    status: string | null
    staff_role: string | null
    person: string | null
    member_person: string | null
  }
  let user: UserRow | null
  try {
    const res = await directusFetch<{ data: UserRow[] }>(event, '/users', {
      accessToken: serverToken,
      query: {
        filter: { email: { _icontains: email } },
        fields: 'id,email,first_name,last_name,status,staff_role,person,member_person',
        limit: 20,
      },
    })
    user =
      (res.data ?? []).find(
        (row) =>
          normalizeMemberEmail(row.email) === email &&
          row.status === 'active' &&
          String(row.staff_role ?? 'none') !== 'none',
      ) ?? null
  } catch {
    return { message: STAFF_RESET_ACK }
  }
  if (!user) return { message: STAFF_RESET_ACK }

  let personId = user.person || user.member_person || ''
  let firstName = user.first_name ?? ''
  if (personId) {
    try {
      const person = await directusFetch<{
        data: { first_name: string | null } | null
      }>(event, `/items/people/${personId}`, {
        accessToken: serverToken,
        query: { fields: 'first_name' },
      })
      firstName = person.data?.first_name ?? firstName
    } catch {
      // fall through to email lookup
    }
  }
  if (!personId) {
    try {
      const people = await directusFetch<{
        data: Array<{ id: string; first_name: string | null }>
      }>(event, '/items/people', {
        accessToken: serverToken,
        query: {
          filter: { email: { _icontains: email } },
          fields: 'id,first_name,email',
          limit: 20,
        },
      })
      const match = (people.data ?? []).find(
        (row) => normalizeMemberEmail((row as { email?: string }).email) === email,
      )
      if (match) {
        personId = match.id
        firstName = match.first_name ?? firstName
      }
    } catch {
      // The user row alone is enough for a staff reset token.
    }
  }

  try {
    const adminToken = await directusAdminToken(event).catch(() => serverToken)
    await sendAccountSetupLink(event, {
      personId: personId || null,
      userId: user.id,
      email,
      firstName,
      adminToken,
    })
  } catch {
    // generic ack
  }
  return { message: STAFF_RESET_ACK }
})
