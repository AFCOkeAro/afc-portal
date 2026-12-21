import { createHash } from 'node:crypto'
import type { H3Event } from 'h3'
import {
  isMemberOnlyStaffRoles,
  loginCredentialsSchema,
  primaryStaffRole,
  userStaffRoles,
  type AuthSession,
  type LoginCredentials,
  type PortalUser,
} from '@afc/shared'
import { DirectusAuthError, directusFetch } from '../../utils/directus'
import {
  isUserEmailVerified,
  issueLoginEmailChallenge,
} from '../../utils/login-verification'
import { loadProfileStatusForPerson } from '../../utils/login-profile-status'
import { canonicalPortalRoles } from '../../utils/custom-grants'
import { resolvePersonScopeHints } from '../../utils/person-scope'
import { STUB_ACCESS_TOKEN, clearPortalSession, writeSession } from '../../utils/session'
import {
  checkPublicRateLimit,
  evictExpiredPublicRateLimitBuckets,
  resolveRateLimitKey,
} from '../../utils/public-rate-limit'
import { findStubIdentity, stubAuthEnabled } from '../../utils/stub-identities'

/**
 * POST /api/auth/login
 *
 * Signs a user in and seals the session cookie. Two paths:
 *
 *   - stub: `NUXT_STUB_AUTH=true`, answers from seeded local identities. See
 *     `server/utils/stub-identities.ts` for what that is and is not.
 *   - Directus: exchanges the credentials for an access token, then reads the
 *     portal's custom user fields with that token. This path is written but
 *     unexercised — the Directus project does not exist yet, so the honest
 *     statement is that it has never returned a token.
 *
 * RATE LIMIT (AFC-1428, the 2026-12-08 security review P0). This was the one
 * identity edge with no throttle: register, member-password, member-otp,
 * worker claim and every public route already call the shared limiter, login
 * did not, and an unthrottled credential-stuffing edge against a portal that
 * holds children's membership, welfare and finance data is not a residual
 * risk anyone accepted in writing. Two buckets, stricter than the register
 * edge because a login attempt is cheap to script:
 *
 *   - `login-ip:<CDN-attested IP>` — 20/min. Checked BEFORE any session
 *     work, so an over-budget source burns nothing but the bucket check.
 *   - `login-email:<sha256(normalized email)>` — 8/min. The email is hashed
 *     for the bucket key (the map is process memory, but the key should not
 *     carry raw addresses), and checked after the body parses. Both buckets
 *     count every attempt, success included: v1 is an attempt budget, not a
 *     failure counter; a per-account failure counter with success-reset is
 *     the recorded follow-up (see the task).
 *
 * Over either budget the answer is 429 with a Retry-After. Unlike the
 * member-password ack, a distinguishable 429 leaks nothing here: the bucket
 * only fills because the caller filled it, and the response must be honest
 * to a locked-out staff member trying to work.
 *
 * The user's own token, not the scoped server token, is stored: the grants the
 * Directus policy applies to that token are what the portal is built around.
 */

/** Logins per IP per minute. Overridable for office networks behind one NAT. */
const LOGIN_MAX_PER_IP = positiveIntEnv('AFC_LOGIN_RATE_MAX_IP', 20)
/** Logins per hashed email per minute. */
const LOGIN_MAX_PER_EMAIL = positiveIntEnv('AFC_LOGIN_RATE_MAX_EMAIL', 8)

function positiveIntEnv(name: string, fallback: number): number {
  const parsed = Number(process.env[name])
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

/** Eviction cadence, mirroring the register edge (review DF2). */
let loginRequestsSinceEviction = 0

export default defineEventHandler(async (event) => {
  const headers = event.node.req.headers as Record<string, string | string[] | undefined>
  const socket = event.node.req.socket?.remoteAddress

  // DF2 (2026-12-08 review): the register edge runs opportunistic eviction
  // every 100th request so the 10k-bucket map cannot grow with the internet;
  // login adds two key families (IP + hashed email), so it must participate
  // the same way or a random-email spray washes live buckets out faster.
  loginRequestsSinceEviction += 1
  if (loginRequestsSinceEviction >= 100) {
    loginRequestsSinceEviction = 0
    evictExpiredPublicRateLimitBuckets()
  }

  const ipLimit = checkPublicRateLimit(
    resolveRateLimitKey(headers, socket, 'login-ip'),
    Date.now(),
    { maxRequests: LOGIN_MAX_PER_IP },
  )
  if (!ipLimit.allowed) {
    return loginRateLimited(event, ipLimit.retryAfterMs)
  }

  // A stale session must not survive a new sign-in.
  await clearPortalSession(event)

  const parsed = loginCredentialsSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter an email address and a password',
      data: {
        code: 'invalid_credentials_format',
        fields: fieldErrors(parsed.error),
      },
    })
  }
  const credentials = parsed.data as LoginCredentials

  const emailLimit = checkPublicRateLimit(
    // DF3 (2026-12-08 review): Directus matches the login address as stored
    // (exact-string comparison at /auth/login), and the sha256 here keys on
    // trim + lowercase. Lowercasing can only MERGE address variants into one
    // bucket — a conservative direction that can never split one account
    // into several 8/min budgets — so the per-account bound holds even for
    // addresses Directus treats as one identity.
    `login-email:${createHash('sha256')
      .update(credentials.email.trim().toLowerCase())
      .digest('hex')}`,
    Date.now(),
    { maxRequests: LOGIN_MAX_PER_EMAIL },
  )
  if (!emailLimit.allowed) {
    return loginRateLimited(event, emailLimit.retryAfterMs)
  }

  const stub = stubAuthEnabled(event)
  const { accessToken, refreshToken, user } = stub
    ? stubSession(credentials)
    : await directusSession(event, credentials)

  // Required email verification (board request Dec 2026): both members and
  // staff must prove control of the account email before the session is
  // issued. Stub identities bypass this local-only path.
  if (!stub) {
    const verified = await isUserEmailVerified(event, user.id)
    if (!verified) {
      const forwarded = headers['x-forwarded-for']
      const ip =
        (Array.isArray(forwarded) ? forwarded.join(',') : String(forwarded ?? ''))
          .split(',')[0]
          ?.trim() ??
        socket ??
        ''
      const requestIpHash = ip ? createHash('sha256').update(ip).digest('hex') : null
      const challenge = await issueLoginEmailChallenge(event, {
        userId: user.id,
        email: user.email,
        firstName: user.firstName,
        requestIpHash,
      })
      return {
        verification_required: true as const,
        challenge_id: challenge.id,
        email: challenge.email,
        expires_at: challenge.expiresAt,
      }
    }
  }

  const now = new Date()
  const session: AuthSession = {
    user,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
  }
  await writeSession(event, { accessToken, refreshToken, session })
  const profileStatus = await loadProfileStatusForPerson(event, user.personId)

  return { ...session, profile_status: profileStatus }
})

interface DirectusAuthResponse {
  data: {
    access_token: string
    refresh_token: string | null
    expires: number
  }
}

interface DirectusUserResponse {
  data: {
    id: string
    email: string
    first_name: string | null
    staff_role: PortalUser['staffRole'] | null
    staff_roles?: string[] | null
    branch: string | null
    branch_ids: string[] | null
    department_ids: string[] | null
    person: string | null
    member_person: string | null
    area: string | null
    zone: string | null
    zone_ids: string[] | null
  }
}

export async function directusSession(
  event: H3Event,
  credentials: LoginCredentials,
): Promise<{ accessToken: string; refreshToken: string | null; user: PortalUser }> {
  let auth: DirectusAuthResponse
  try {
    auth = await directusFetch<DirectusAuthResponse>(event, '/auth/login', {
      method: 'POST',
      body: { email: credentials.email, password: credentials.password },
    })
  } catch (cause) {
    if (cause instanceof DirectusAuthError) {
      // Deliberately vague: a distinct message for "no such account" and "wrong
      // password" tells an unauthenticated caller which emails are registered.
      throw createError({
        statusCode: 401,
        statusMessage: 'Email address or password is incorrect',
        data: { code: 'invalid_credentials' },
      })
    }
    throw cause
  }

  const baseUserFields = [
    'id',
    'email',
    'first_name',
    'staff_role',
    'staff_roles',
    'branch',
    'branch_ids',
    'department_ids',
    'person',
    'area',
    'zone',
    'zone_ids',
  ]
  let me = await directusFetch<DirectusUserResponse>(event, '/users/me', {
    accessToken: auth.data.access_token,
    query: {
      fields: [...baseUserFields, 'member_person'].join(','),
    },
  })
  // Directus answers /users/me with only { id } when any requested field is
  // not granted (legacy policies missing member_person). Retry without that
  // optional field so the staff role/scope still resolve; migration 0221
  // brings every policy up to date for future logins.
  if (!me.data || typeof me.data.email !== 'string') {
    me = await directusFetch<DirectusUserResponse>(event, '/users/me', {
      accessToken: auth.data.access_token,
      query: { fields: baseUserFields.join(',') },
    })
  }

  const rawRoles =
    Array.isArray(me.data.staff_roles) && me.data.staff_roles.length > 0
      ? me.data.staff_roles
      : me.data.staff_role
        ? [me.data.staff_role]
        : []
  const staffRoles = canonicalPortalRoles(
    userStaffRoles({
      staffRole: me.data.staff_role ?? 'none',
      staffRoles: rawRoles,
    }).map(String),
  )
  const primaryRole = staffRoles[0] ?? primaryStaffRole(staffRoles)
  const personId = me.data.person ?? me.data.member_person ?? null
  const memberOnly = isMemberOnlyStaffRoles(staffRoles.map(String)) && Boolean(personId)
  const needsHints =
    personId &&
    (memberOnly ||
      (!me.data.branch &&
        !(me.data.branch_ids ?? []).length &&
        !me.data.zone &&
        !(me.data.zone_ids ?? []).length &&
        !me.data.area))
  const hints = needsHints
    ? await resolvePersonScopeHints(
        event,
        String(useRuntimeConfig(event).directusServerToken ?? '') ||
          auth.data.access_token,
        personId,
      ).catch(() => ({ areaId: null, zoneId: null, branchId: null, level: null }))
    : { areaId: null, zoneId: null, branchId: null, level: null }
  const branchIds = memberOnly ? [] : [...(me.data.branch_ids ?? [])]
  if (memberOnly) {
    if (hints.branchId) branchIds.push(hints.branchId)
  } else if (hints.branchId && !branchIds.includes(hints.branchId)) {
    branchIds.push(hints.branchId)
  }
  const zoneIds = memberOnly ? [] : [...(me.data.zone_ids ?? [])]
  if (memberOnly) {
    if (!hints.branchId && hints.zoneId) zoneIds.push(hints.zoneId)
  } else if (hints.zoneId && !zoneIds.includes(hints.zoneId)) {
    zoneIds.push(hints.zoneId)
  }
  if (zoneIds.length > 0) {
    const lookupToken =
      String(useRuntimeConfig(event).directusServerToken ?? '') || auth.data.access_token
    const zoneBranches = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/branches',
      {
        accessToken: lookupToken,
        query: {
          fields: 'id',
          limit: -1,
          filter: { zone: { _in: zoneIds } },
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    for (const row of zoneBranches.data ?? []) {
      const id = String(row.id)
      if (!branchIds.includes(id)) branchIds.push(id)
    }
  }
  return {
    accessToken: auth.data.access_token,
    refreshToken: auth.data.refresh_token,
    user: {
      id: me.data.id,
      email: me.data.email,
      firstName: me.data.first_name,
      // A user with no `staff_role` set is treated as `none`, which grants
      // nothing. Failing closed on an unset role is the only safe default: a
      // null here must not become "treat as admin".
      staffRole: primaryRole,
      staffRoles: staffRoles.map(String),
      branchId: memberOnly
        ? (hints.branchId ?? null)
        : (me.data.branch ?? hints.branchId ?? null),
      branchIds,
      departmentIds: me.data.department_ids ?? [],
      personId,
      areaId: memberOnly
        ? (hints.areaId ?? null)
        : (me.data.area ?? hints.areaId ?? null),
      zoneId: memberOnly
        ? hints.branchId
          ? null
          : (hints.zoneId ?? null)
        : (me.data.zone ?? hints.zoneId ?? null),
      zoneIds,
    },
  }
}

function stubSession(credentials: LoginCredentials): {
  accessToken: string
  refreshToken: string | null
  user: PortalUser
} {
  const user = findStubIdentity(credentials.email, credentials.password)
  if (!user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Email address or password is incorrect',
      data: { code: 'invalid_credentials' },
    })
  }
  return { accessToken: STUB_ACCESS_TOKEN, refreshToken: null, user }
}

/** Flatten zod issues into `{ "field": "message" }` for display beside inputs. */
function fieldErrors(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.')
    if (key && !fields[key]) fields[key] = issue.message
  }
  return fields
}

/**
 * The single 429 both budgets return. `retryAfterMs` is the limiter's own
 * number; H3 turns the thrown error into the response and the header we set
 * here travels with it.
 */
function loginRateLimited(event: H3Event, retryAfterMs: number) {
  setResponseHeader(event, 'retry-after', Math.max(1, Math.ceil(retryAfterMs / 1000)))
  throw createError({
    statusCode: 429,
    statusMessage: 'Too many login attempts. Try again shortly.',
    data: { code: 'login_rate_limited', retryAfterMs },
  })
}
