import type { H3Event } from 'h3'
import {
  ageGroupFromAge,
  canonicalPhoneDigits,
  diffProfileSnapshot,
  normalizePhoneE164,
} from '@afc/shared'
import { flagProfileForReview } from '../../utils/profile-review'
import { z } from 'zod'
import { DirectusAuthError, directusFetch } from '../../utils/directus'
import {
  ensureGuardianHousehold,
  isEligibleGuardianRow,
} from '../../utils/guardian-household'
import { signMembershipToken, verifyMembershipToken } from '../../utils/membership-token'
import { signTurnstileReceipt } from '../../utils/turnstile-receipt'
import {
  MEMBER_PASSWORD_RESET_EXPIRY_MINUTES,
  hashMemberResetToken,
  randomMemberResetToken,
} from '../../utils/member-password-reset'
import { signEmailConfirmToken } from '../../utils/email-confirm'
import {
  memberMailTransportConfigured,
  sendMemberPasswordResetEmail,
  sendMemberWelcomeEmail,
} from '../../utils/member-mail'
import {
  checkPublicRateLimit,
  evictExpiredPublicRateLimitBuckets,
  resolveRateLimitKey,
} from '../../utils/public-rate-limit'

/**
 * POST /api/public/membership — step 1 of the public two-step form.
 *
 * Creates (or finds) a member `people` row from the public form. No event
 * registration happens here. The response carries a short-lived signed
 * membership token; step 2 presents it to `/api/register`, which links the
 * resulting event registration to this person.
 *
 * Duplicate policy: an exact normalized email + phone match returns the
 * existing person and a fresh token (safe retry / returning member). A
 * partial match returns 409 without revealing which field matched, so the
 * route cannot be used to enumerate members one field at a time.
 *
 * This route uses the server token for the people write for the first
 * public-membership release. A dedicated least-privilege `membership_writer`
 * role is the follow-up hardening item; the route is server-side only.
 */

const GENDERS = ['male', 'female'] as const
const MARITAL = ['single', 'married', 'widowed', 'divorced', 'separated'] as const
const EDUCATION = [
  'none',
  'primary',
  'secondary',
  'post_secondary',
  'undergraduate',
  'post_tertiary',
] as const
const EMPLOYMENT = ['unemployed', 'employed', 'self_employed'] as const
const MEMBER_ORIGINS = ['member', 'other_area', 'visitor'] as const
const SECONDARY_DEPARTMENTS = ['art', 'commercial', 'science'] as const
const POST_SECONDARY_STATUSES = ['awaiting_result', 'processing_admission'] as const
const UNDERGRADUATE_LEVELS = ['100', '200', '300', '400', '500', '600'] as const
const POST_TERTIARY_STATUSES = [
  'graduated',
  'nysc_awaiting',
  'nysc_serving',
  'postgraduate',
] as const

function portalBaseUrl(event: H3Event): string {
  const configured = String(useRuntimeConfig(event).public?.siteUrl ?? '').trim()
  return (configured || 'https://office.afcokearo.org').replace(/\/+$/, '')
}

async function sendWelcome(
  event: H3Event,
  created: boolean,
  personId: string,
  email: string,
  firstName: string,
): Promise<void> {
  if (!created || !email || !memberMailTransportConfigured()) return
  const base = portalBaseUrl(event)
  const config = useRuntimeConfig(event)
  const confirmUrl =
    `${base}/api/public/email-confirm?token=` +
    signEmailConfirmToken(String(config.sessionSecret ?? ''), personId, email)
  try {
    await sendMemberWelcomeEmail(event, {
      to: email,
      firstName,
      loginUrl: `${base}/login`,
      memberUrl: `${base}/member`,
      confirmUrl,
    })
  } catch {
    // The account exists; a welcome-mail failure is reported nowhere and
    // never blocks the event step. The member can still use "Set password".
  }
}

/**
 * Optional enum that tolerates the public form's empty-string sentinel.
 * The WordPress handler posts every optional field, using '' for the ones the
 * selected education level does not use; a bare z.enum(...).optional() rejects
 * '' and failed every registration with a 400 before it reached the event step.
 */
function optionalEnum<T extends [string, ...string[]]>(values: T) {
  return z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.enum(values).optional(),
  )
}

const optionalYear = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  z.coerce.number().int().min(1950).max(2100).optional(),
)

/** The No Access role every member login carries (see ensureMemberUser). */
const NO_ACCESS_ROLE = 'b9f6ca03-313f-533d-9315-851744a4b21d'

const schema = z.object({
  membership_token: z.string().trim().max(2048).optional().or(z.literal('')),
  first_name: z.string().trim().min(1).max(120),
  last_name: z.string().trim().min(1).max(120),
  other_names: z.string().trim().max(255).optional().or(z.literal('')),
  gender: z.enum(GENDERS),
  // Email is optional for the current event registration; phone remains the
  // required identity channel. A present email must still be valid.
  email: z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.string().trim().email().max(255).optional(),
  ),
  phone: z.string().trim().min(7).max(40),
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  marital_status: z.enum(MARITAL),
  member_origin: z.enum(MEMBER_ORIGINS).default('member'),
  branch_code: z.string().trim().max(64).optional().or(z.literal('')),
  other_area: z.string().trim().max(160).optional().or(z.literal('')),
  other_branch: z.string().trim().max(160).optional().or(z.literal('')),
  education_level: z.enum(EDUCATION),
  primary_level: optionalEnum([
    'basic_1',
    'basic_2',
    'basic_3',
    'basic_4',
    'basic_5',
    'basic_6',
    'basic_7',
    'basic_8',
    'basic_9',
  ]),
  secondary_level: optionalEnum(['upper_basic_1', 'upper_basic_2', 'upper_basic_3']),
  secondary_department: optionalEnum(['art', 'commercial', 'science']),
  post_secondary_status: optionalEnum(['awaiting_result', 'processing_admission']),
  post_secondary_level: optionalEnum(['nd_1', 'nd_2', 'hnd_1', 'hnd_2']),
  undergraduate_level: optionalEnum(['100', '200', '300', '400', '500', '600']),
  admission_year: optionalYear,
  course_of_study: z.string().trim().max(200).optional().or(z.literal('')),
  institution: z.string().trim().max(255).optional().or(z.literal('')),
  graduation_year: optionalYear,
  post_tertiary_status: optionalEnum([
    'graduated',
    'nysc_awaiting',
    'nysc_serving',
    'postgraduate',
  ]),
  employment_status: z.enum(EMPLOYMENT),
  occupation: z.string().trim().max(200).optional().or(z.literal('')),
  years_experience: z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.coerce.number().int().min(0).max(80).optional(),
  ),
  alternate_phone: z.string().trim().max(40).optional().or(z.literal('')),
  // Owner rule 2026-12-02: a complete address is required before membership.
  // Bus stop and landmark stay optional; they help a driver, but the house
  // number + street + LGA + city + state + country identify the member.
  address_house_number: z.string().trim().min(1, 'House number is required').max(120),
  address_street: z.string().trim().min(1, 'Street is required').max(200),
  address_bus_stop: z.string().trim().max(200).optional().or(z.literal('')),
  address_landmark: z.string().trim().max(200).optional().or(z.literal('')),
  address_lga: z.string().trim().min(1, 'LGA is required').max(120),
  address_city: z.string().trim().min(1, 'City or town is required').max(120),
  address_state: z.string().trim().min(1, 'State is required').max(120),
  address_country: z.string().trim().min(1, 'Country is required').max(80),
  address_latitude: z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.coerce.number().min(-90).max(90).optional(),
  ),
  address_longitude: z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.coerce.number().min(-180).max(180).optional(),
  ),
  password: z.string().min(8).max(128).optional(),
  consent_data: z.literal(true),
  consent_media: z.boolean().default(false),
  /** Public WhatsApp opt-in (AFC-1307). Optional; stored as a consent_records row. */
  consent_whatsapp: z.boolean().default(false),
  guardian_name: z.string().trim().max(200).optional(),
  guardian_phone: z.string().trim().max(40).optional(),
  guardian_email: z.string().trim().email().max(255).optional().or(z.literal('')),
  guardian_consent: z.boolean().default(false),
  turnstile_token: z.string().optional(),
})

interface PersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  date_of_birth: string | null
  membership_status: string | null
  person_type: string | null
}

interface BranchRow {
  id: string
  name: string
  code: string
}

let requestsSinceEviction = 0

function normalizeEmail(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

/** Stored E.164 shape, or null when the number is not usable. */
function normalizePhoneOrNull(value: string | null | undefined): string | null {
  return normalizePhoneE164(value)
}

function ageFromDob(value: string): number | null {
  const born = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(born.getTime())) return null
  if (born.toISOString().slice(0, 10) !== value) return null
  const now = new Date()
  let age = now.getUTCFullYear() - born.getUTCFullYear()
  const month = now.getUTCMonth() - born.getUTCMonth()
  if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) {
    age -= 1
  }
  if (age < 0 || age > 120) return null
  return age
}

function statusForAge(age: number): 'child' | 'youth' | 'member' {
  if (age < 13) return 'child'
  if (age < 18) return 'youth'
  return 'member'
}

function splitName(value: string): { first: string; last: string } {
  const parts = value.trim().split(/\s+/).filter(Boolean)
  return {
    first: parts[0] ?? value.trim(),
    last: parts.length > 1 ? parts.slice(1).join(' ') : (parts[0] ?? value.trim()),
  }
}

async function verifyTurnstile(
  event: H3Event,
  body: Record<string, unknown>,
): Promise<void> {
  const config = useRuntimeConfig(event)
  const secret = String(config.turnstileSecretKey ?? '')
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw createError({
        statusCode: 503,
        statusMessage:
          'Human verification is not configured for this deployment. The public membership form is closed.',
        data: { code: 'bot_verification_unavailable' },
      })
    }
    return
  }
  const token = typeof body.turnstile_token === 'string' ? body.turnstile_token : ''
  if (!token) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Complete the human verification and submit again',
      data: { code: 'bot_verification_required' },
    })
  }
  let ok = false
  try {
    const response = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        body: new URLSearchParams({ secret, response: token }),
      },
    )
    const verdict = (await response.json()) as {
      success?: boolean
      'error-codes'?: string[]
    }
    ok = verdict?.success === true
    if (!ok) {
      // Never log the token or the visitor's details; the Cloudflare code is
      // enough to separate an expired token from a hostname/secret mismatch.
      console.warn(
        JSON.stringify({
          event: 'turnstile_rejected',
          route: 'membership',
          http: response.status,
          codes: verdict?.['error-codes'] ?? [],
        }),
      )
    }
  } catch {
    console.warn(
      JSON.stringify({
        event: 'turnstile_rejected',
        route: 'membership',
        codes: ['network_error'],
      }),
    )
    ok = false
  }
  if (!ok) {
    throw createError({
      statusCode: 403,
      statusMessage: 'The human verification did not pass — try again',
      data: { code: 'bot_verification_failed' },
    })
  }
}

async function findPeople(
  event: H3Event,
  serverToken: string,
  email: string,
  phone: string,
): Promise<PersonRow[]> {
  const clauses: Record<string, unknown>[] = []
  if (email) clauses.push({ email: { _icontains: email } })
  if (phone.length >= 7) clauses.push({ phone: { _icontains: phone.slice(-7) } })
  const query = clauses.length > 0 ? { _or: clauses } : {}
  const response = await directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
    accessToken: serverToken,
    query: {
      filter: JSON.stringify(query),
      fields:
        'id,first_name,last_name,email,phone,date_of_birth,membership_status,person_type,is_minor,status',
      limit: 20,
    },
  })
  return response.data ?? []
}

/**
 * Identity proof for the partial-match path (AFC-1452, the 2026-12-08
 * member-flow review). The exact-match path (same email + phone + last
 * name) already continues seamlessly; a PARTIAL match — the normal case for
 * an existing member whose phone or name spelling drifted from the church
 * record — used to 409 and dead-end the whole WP flow, discarding the form.
 *
 * When the form supplied a password, the submitter can now PROVE they own
 * the existing record: the member account for that email (and ONLY a member
 * account — staff_role none + No Access role, so a staff password typed
 * into the public form never completes a claim) is verified through the
 * real Directus /auth/login. On success the linked person row is returned
 * and the handler runs the same supersede-and-continue flow as the exact
 * path, so one submit completes BOTH the membership update and the event
 * registration.
 *
 * Enumeration safety: a wrong password or a missing member account returns
 * null and the handler keeps the unchanged 409 membership_exists — no new
 * oracle, no different message, no timing shape beyond the one /auth/login
 * attempt the rate limiter already bounds.
 */
async function verifyPasswordClaim(
  event: H3Event,
  serverToken: string,
  email: string,
  password: string | undefined,
): Promise<PersonRow | undefined> {
  if (!password || !email) return undefined
  interface ClaimUser {
    id: string
    email: string | null
    role: string | null
    staff_role: string | null
    person: string | null
    member_person: string | null
  }
  let user: ClaimUser | null = null
  try {
    const found = await directusFetch<{ data: ClaimUser[] }>(event, '/users', {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({ email: { _eq: email } }),
        fields: 'id,email,role,staff_role,person,member_person',
        limit: 1,
      },
    })
    user = found.data?.[0] ?? null
  } catch {
    // An unreadable user store must not invent a claim; the handler's own
    // people lookup has already failed closed above for that shape.
    return undefined
  }
  if (!user?.email) return undefined
  if (
    String(user.staff_role ?? 'none') !== 'none' ||
    String(user.role ?? '') !== NO_ACCESS_ROLE
  ) {
    return undefined
  }
  try {
    await directusFetch(event, '/auth/login', {
      method: 'POST',
      body: { email: user.email, password },
    })
  } catch (error) {
    if (error instanceof DirectusAuthError) return undefined
    // Not a credentials failure: an infrastructure error here must surface
    // as the 5xx it is, not as a silent "no claim" (which would answer 409
    // for a Directus outage).
    throw error
  }
  const personId = user.member_person || user.person || null
  if (!personId) return undefined
  const row = await directusFetch<{ data: PersonRow | null }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: serverToken,
      query: {
        fields:
          'id,first_name,last_name,email,phone,date_of_birth,membership_status,person_type',
      },
    },
  ).catch(() => null)
  return row?.data ?? undefined
}

async function createPerson(
  event: H3Event,
  serverToken: string,
  payload: Record<string, unknown>,
): Promise<string> {
  try {
    const response = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/people',
      { method: 'POST', accessToken: serverToken, body: payload },
    )
    if (!response?.data?.id) throw new Error('missing person id')
    return response.data.id
  } catch (error) {
    if (error instanceof DirectusAuthError) {
      throw createError({
        statusCode: 503,
        statusMessage: 'The membership service is not configured correctly.',
        data: { code: 'membership_writer_unavailable' },
      })
    }
    throw createError({
      statusCode: 502,
      statusMessage: 'The membership could not be saved — try again shortly.',
      data: { code: 'membership_failed' },
    })
  }
}

interface MemberAccountResult {
  created: boolean
  exists: boolean
  /** AFC-1454: the set-password link was emailed (existing member-owned account). */
  password_link_sent?: boolean
}

/**
 * Create the member's Directus login. The account carries the No Access role
 * and staff_role none: the member portal reads through the server token and
 * never needs a Directus grant. `person` is the link the member session uses
 * to find its own record.
 */
/**
 * Email the member's one-time set-password link (AFC-1454).
 *
 * Mirrors the core of POST /api/auth/member-password/request (prune -> mint
 * -> store the keyed hash -> send) so a form-filling member whose account
 * already exists gets the ONE-CLICK recovery instead of the silent password
 * drop that left them at "incorrect password". Never blocks the membership
 * response: every failure answers false and the confirmation page still
 * points at the manual forgot-password route.
 */
async function sendMemberSetPasswordLink(
  event: H3Event,
  serverToken: string,
  personId: string,
  email: string,
  firstName: string,
): Promise<boolean> {
  if (!memberMailTransportConfigured()) return false
  const config = useRuntimeConfig(event)
  const siteUrl = String(config.siteUrl ?? '').replace(/\/+$/, '')
  const pepper = String(config.sessionSecret ?? '')
  if (!siteUrl || !pepper) return false
  try {
    // One live token per person: the request route prunes before minting so
    // an older link cannot be replayed after a newer request.
    await directusFetch(event, '/items/member_password_reset_tokens', {
      method: 'DELETE',
      accessToken: serverToken,
      query: { filter: JSON.stringify({ person: { _eq: personId } }) },
    })
    const token = randomMemberResetToken()
    const tokenHash = hashMemberResetToken(token, pepper)
    const requestedAt = new Date()
    const expiresAt = new Date(
      requestedAt.getTime() + MEMBER_PASSWORD_RESET_EXPIRY_MINUTES * 60 * 1000,
    )
    await directusFetch(event, '/items/member_password_reset_tokens', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        person: personId,
        token_hash: tokenHash,
        requested_at: requestedAt.toISOString(),
        expires_at: expiresAt.toISOString(),
      },
    })
    await sendMemberPasswordResetEmail(event, {
      to: email,
      firstName,
      resetUrl: `${siteUrl}/member/reset?token=${token}`,
    })
    return true
  } catch {
    return false
  }
}

async function ensureMemberUser(
  event: H3Event,
  serverToken: string,
  personId: string,
  email: string,
  firstName: string,
  lastName: string,
  password: string | undefined,
): Promise<MemberAccountResult> {
  // A public registration without an email cannot create a login account.
  if (!password || !email) return { created: false, exists: false }
  const found = await directusFetch<{
    data: Array<{
      id: string
      email: string | null
      role: string | null
      staff_role: string | null
      member_person: string | null
    }>
  }>(event, '/users', {
    accessToken: serverToken,
    query: {
      filter: JSON.stringify({
        _or: [{ email: { _eq: email } }, { member_person: { _eq: personId } }],
      }),
      fields: 'id,email,role,staff_role,member_person',
      limit: 1,
    },
  })
  const existing = found.data?.[0]
  if (existing) {
    // AFC-1314 item 4: a staff-email collision must refuse, not silently
    // set no password. The old shape returned account_exists and left the
    // member unable to log in with the password they just typed — the
    // message tells them who can sort it out, and the code matches the
    // reset path (account_exists_contact_office).
    if (
      String(existing.staff_role ?? 'none') !== 'none' ||
      String(existing.role ?? '') !== NO_ACCESS_ROLE
    ) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'This email already belongs to a staff account. Contact the church office to complete your membership.',
        data: { code: 'account_exists_contact_office' },
      })
    }
    // AFC-1454 (the 2026-12-08 member-login bug report: "after filling the
    // form, members still can't login — incorrect password"). The old shape
    // returned exists:true and SILENTLY DISCARDED the password the member
    // just typed: their pre-existing account kept its old password (or no
    // password), the form answered success, and the first sign-in failed
    // with "incorrect password" — reproduced end-to-end on staging
    // (repro-pw: form submit #2 -> 200, login with the new password -> 401).
    //
    // The password is deliberately NOT set blind: this is a public route, and
    // "submit a form with someone else's email + your own password" would be
    // an account-takeover primitive. The email-verified path already exists
    // — the member set-password link (AFC-1314/ADR-0014). Mint one NOW, so
    // the member's next step is one click, and tell the caller it was sent
    // (the WP confirmation page words it: "we emailed you a secure link to
    // set your password").
    const passwordLinkSent = await sendMemberSetPasswordLink(
      event,
      serverToken,
      personId,
      email,
      firstName,
    )
    return { created: false, exists: true, password_link_sent: passwordLinkSent }
  }

  try {
    await directusFetch(event, '/users', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        email,
        password,
        first_name: firstName,
        last_name: lastName,
        role: NO_ACCESS_ROLE,
        staff_role: 'none',
        person: personId,
        status: 'active',
        email_notifications: true,
      },
    })
    return { created: true, exists: false }
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage:
        'Your membership was saved, but the member login could not be created. Submit again to retry.',
      data: { code: 'membership_account_failed' },
    })
  }
}

/**
 * Record the public form's WhatsApp opt-in (or explicit refusal) for this
 * person. The event confirmation leg reads the latest unexpired channel row;
 * fail closed if the write fails so an old grant cannot be reused.
 */
async function writeWhatsappConsent(
  event: H3Event,
  serverToken: string,
  personId: string,
  granted: boolean,
  minor: boolean,
  branchId: string | null,
): Promise<void> {
  try {
    await directusFetch(event, '/items/consent_records', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        person: personId,
        channel: 'whatsapp',
        granted,
        consent_type: 'channel',
        basis: granted ? (minor ? 'guardian' : 'explicit_opt_in') : 'not_applicable',
        method: 'digital',
        captured_at: new Date().toISOString(),
        branch: branchId,
      },
    })
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage:
        'Your membership was saved, but the WhatsApp preference could not be stored. Submit again to retry.',
      data: { code: 'membership_consent_failed' },
    })
  }
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The public membership form is not configured.',
      data: { code: 'membership_unavailable' },
    })
  }

  const clientKey = resolveRateLimitKey(
    event.node.req.headers as Record<string, string | string[] | undefined>,
    event.node.req.socket?.remoteAddress,
  )
  const limit = checkPublicRateLimit(clientKey)
  requestsSinceEviction += 1
  if (requestsSinceEviction >= 100) {
    requestsSinceEviction = 0
    evictExpiredPublicRateLimitBuckets()
  }
  if (!limit.allowed) {
    const retrySecs = Math.max(1, Math.ceil(limit.retryAfterMs / 1000))
    setResponseHeader(event, 'Retry-After', retrySecs)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many attempts — try again shortly',
      data: { code: 'rate_limited', retryAfterMs: limit.retryAfterMs },
    })
  }

  const rawBody = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = schema.safeParse(rawBody)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted fields and submit again',
      data: {
        code: 'invalid_membership',
        fields: Object.fromEntries(
          parsed.error.issues.map((issue) => [
            issue.path.join('.') || 'form',
            issue.message,
          ]),
        ),
      },
    })
  }
  const form = parsed.data

  const phone = normalizePhoneOrNull(form.phone)
  if (!phone) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter an 11-digit phone number',
      data: {
        code: 'invalid_membership',
        fields: { phone: 'Enter an 11-digit phone number' },
      },
    })
  }
  const email = normalizeEmail(form.email)

  const age = ageFromDob(form.date_of_birth)
  if (age === null) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter a valid date of birth',
      data: {
        code: 'invalid_membership',
        fields: { date_of_birth: 'Enter a valid date of birth' },
      },
    })
  }
  const minor = age < 18

  const guardianPhone = form.guardian_phone
    ? normalizePhoneOrNull(form.guardian_phone)
    : null
  const guardianEmail = form.guardian_email ? normalizeEmail(form.guardian_email) : ''
  if (minor) {
    if (!form.guardian_name || form.guardian_name.trim().length < 2) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A guardian name is required for a minor',
        data: {
          code: 'invalid_membership',
          fields: { guardian_name: 'A guardian name is required' },
        },
      })
    }
    if (!guardianPhone && !guardianEmail) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A guardian phone or email is required for a minor',
        data: {
          code: 'invalid_membership',
          fields: {
            guardian_phone: 'Enter a guardian phone or email',
          },
        },
      })
    }
    if (!form.guardian_consent) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A guardian must consent to this membership',
        data: {
          code: 'invalid_membership',
          fields: { guardian_consent: 'Guardian consent is required' },
        },
      })
    }
  }

  if (!form.consent_data) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Data consent is required',
      data: {
        code: 'invalid_membership',
        fields: { consent_data: 'Data consent is required' },
      },
    })
  }

  await verifyTurnstile(event, rawBody)

  if (form.member_origin === 'other_area') {
    if (!form.other_area?.trim() || !form.other_branch?.trim()) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Enter the area and branch you attend',
        data: {
          code: 'invalid_membership',
          fields: {
            other_area: 'Enter your area',
            other_branch: 'Enter your branch',
          },
        },
      })
    }
  }

  let branch: BranchRow | null = null
  if (form.member_origin === 'member') {
    if (!form.branch_code?.trim()) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose a branch from the list',
        data: {
          code: 'invalid_membership',
          fields: { branch_code: 'Choose a branch from the list' },
        },
      })
    }
    const branchResponse = await directusFetch<{ data: BranchRow[] }>(
      event,
      '/items/branches',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({ code: { _eq: form.branch_code } }),
          fields: 'id,name,code',
          limit: 1,
        },
      },
    )
    branch = branchResponse.data?.[0] ?? null
    if (!branch) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose a branch from the list',
        data: {
          code: 'invalid_membership',
          fields: { branch_code: 'Choose a branch from the list' },
        },
      })
    }
  }

  if (form.education_level === 'primary' && !form.primary_level) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose the primary class',
      data: {
        code: 'invalid_membership',
        fields: { primary_level: 'Choose Basic 1–9' },
      },
    })
  }
  if (form.education_level === 'secondary' && !form.secondary_level) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose the secondary class',
      data: {
        code: 'invalid_membership',
        fields: { secondary_level: 'Choose Upper Basic 1–3' },
      },
    })
  }
  if (form.education_level === 'secondary' && !form.secondary_department) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose the secondary department',
      data: {
        code: 'invalid_membership',
        fields: { secondary_department: 'Choose Art, Commercial or Science' },
      },
    })
  }
  if (form.education_level === 'post_secondary' && !form.post_secondary_status) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose the post-secondary status',
      data: {
        code: 'invalid_membership',
        fields: {
          post_secondary_status: 'Choose awaiting result or processing admission',
        },
      },
    })
  }
  if (form.education_level === 'undergraduate') {
    const missing: Record<string, string> = {}
    if (!form.undergraduate_level) missing.undergraduate_level = 'Choose your level'
    if (!form.admission_year) missing.admission_year = 'Enter your admission year'
    if (!form.course_of_study?.trim()) missing.course_of_study = 'Enter your course'
    if (!form.institution?.trim()) missing.institution = 'Choose your institution'
    if (Object.keys(missing).length > 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Complete the undergraduate details',
        data: { code: 'invalid_membership', fields: missing },
      })
    }
  }
  if (form.education_level === 'post_tertiary') {
    const missing: Record<string, string> = {}
    if (!form.graduation_year) missing.graduation_year = 'Enter your graduation year'
    if (!form.post_tertiary_status) missing.post_tertiary_status = 'Choose your status'
    if (Object.keys(missing).length > 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Complete the post-tertiary details',
        data: { code: 'invalid_membership', fields: missing },
      })
    }
  }

  const alternatePhone = form.alternate_phone
    ? normalizePhoneOrNull(form.alternate_phone)
    : null
  const readableAddress = [
    [form.address_house_number, form.address_street].filter(Boolean).join(' '),
    form.address_bus_stop ? `Bus stop: ${form.address_bus_stop}` : '',
    form.address_landmark ? `Landmark: ${form.address_landmark}` : '',
    [form.address_lga, form.address_city, form.address_state].filter(Boolean).join(', '),
    form.address_country || 'Nigeria',
  ]
    .filter((part) => String(part ?? '').trim() !== '')
    .join('\n')

  const profileFields: Record<string, unknown> = {
    address: readableAddress || null,
    // The submission itself is the member's confirmation: they just filled
    // the record, so the next annual prompt is due in a year, not immediately.
    profile_verified_at: new Date().toISOString(),
    other_names: form.other_names?.trim() || null,
    alternate_phone: alternatePhone,
    marital_status: form.marital_status,
    occupation: form.occupation?.trim() || null,
    years_experience: form.years_experience ?? null,
    employment_status: form.employment_status,
    education_level: form.education_level,
    primary_level: form.primary_level ?? null,
    secondary_level: form.secondary_level ?? null,
    secondary_department: form.secondary_department ?? null,
    post_secondary_status: form.post_secondary_status ?? null,
    post_secondary_level: form.post_secondary_level ?? null,
    undergraduate_level: form.undergraduate_level ?? null,
    admission_year: form.admission_year ?? null,
    course_of_study: form.course_of_study?.trim() || null,
    institution: form.institution?.trim() || null,
    graduation_year: form.graduation_year ?? null,
    post_tertiary_status: form.post_tertiary_status ?? null,
    address_house_number: form.address_house_number?.trim() || null,
    address_street: form.address_street?.trim() || null,
    address_bus_stop: form.address_bus_stop?.trim() || null,
    address_landmark: form.address_landmark?.trim() || null,
    address_lga: form.address_lga?.trim() || null,
    address_city: form.address_city?.trim() || null,
    address_state: form.address_state?.trim() || null,
    address_country: form.address_country?.trim() || 'Nigeria',
    address_latitude: form.address_latitude ?? null,
    address_longitude: form.address_longitude ?? null,
    member_origin: form.member_origin,
    other_area: form.other_area?.trim() || null,
    other_branch: form.other_branch?.trim() || null,
  }

  let existing: PersonRow[] = []
  try {
    existing = await findPeople(event, serverToken, email, phone)
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: 'The membership check is unavailable — try again shortly.',
      data: { code: 'membership_lookup_failed' },
    })
  }

  let exact = existing.find(
    (row) =>
      (!email || normalizeEmail(row.email) === email) &&
      normalizePhoneOrNull(row.phone) === phone &&
      normalizeEmail(row.last_name) === normalizeEmail(form.last_name),
  )

  // Lookup-claim path (Dec 2026): step 0 proved surname + one contact
  // channel against exactly one record and minted a signed claim; the
  // "fill the form myself" skip carries it so edited contacts UPDATE that
  // record (supersede flow below) instead of minting a duplicate person.
  // Honoured only when the submitted surname still matches the record.
  if (!exact && form.membership_token) {
    const lookupClaim = verifyMembershipToken(event, form.membership_token)
    if (lookupClaim?.purpose === 'lookup' && lookupClaim.pid) {
      const claimed = await directusFetch<{ data: PersonRow | null }>(
        event,
        `/items/people/${lookupClaim.pid}`,
        {
          accessToken: serverToken,
          query: {
            fields:
              'id,first_name,last_name,email,phone,date_of_birth,membership_status,person_type',
          },
        },
      ).catch(() => null)
      if (
        claimed?.data &&
        normalizeEmail(claimed.data.last_name) === normalizeEmail(form.last_name)
      ) {
        exact = claimed.data
      }
    }
  }

  // Fuzzy identity fallback (Dec 2026): exact full name + exact date of
  // birth against exactly one register row is the same person even when
  // both contact channels changed (the Jeremiah/Mary duplicates). Runs
  // after Turnstile verification above; unique-match only.
  if (!exact && form.date_of_birth) {
    try {
      const fuzzyRows = await directusFetch<{ data: PersonRow[] }>(
        event,
        '/items/people',
        {
          accessToken: serverToken,
          query: {
            filter: JSON.stringify({
              _and: [
                { last_name: { _icontains: form.last_name } },
                { date_of_birth: { _eq: form.date_of_birth } },
              ],
            }),
            fields:
              'id,first_name,last_name,email,phone,date_of_birth,membership_status,person_type',
            limit: 10,
          },
        },
      )
      const normName = (value: unknown) =>
        String(value ?? '')
          .trim()
          .toLowerCase()
          .replace(/\s+/g, ' ')
      const wantedFirst = normName(form.first_name)
      const wantedLast = normName(form.last_name)
      const fuzzyHits = (fuzzyRows.data ?? []).filter(
        (row) =>
          normName(row.last_name) === wantedLast &&
          (normName(row.first_name) === wantedFirst ||
            normName(row.first_name).includes(wantedFirst) ||
            wantedFirst.includes(normName(row.first_name))),
      )
      if (fuzzyHits.length === 1) exact = fuzzyHits[0]
    } catch {
      // Fuzzy aid only; exact/partial/create paths below still apply.
    }
  }

  // AFC-1452: partial-match continuation. When the record exists but the
  // form's details drift from it (phone changed, name spelling, guardian
  // record vs member record), the submitter can still complete everything in
  // one pass by proving identity — two evidence channels, in order:
  //
  //   1. A signed membership_token minted by the member-profile step AFTER a
  //      password proof (registration-profile.js stashes it in the form).
  //      The claim is honoured only when its email and phone equal the
  //      submitted contact, so the proof travels with THIS submission.
  //   2. The form password, verified live against the member account for
  //      that email (member logins only — staff accounts refuse).
  //
  // On success `exact` becomes the verified person and the flow below runs
  // exactly as it does for an exact match; on failure the unchanged 409
  // below fires and the WP confirmation copy explains the claim paths.
  let passwordVerified = false
  let tokenVerified = false
  if (!exact && existing.length > 0) {
    const claim = verifyMembershipToken(event, form.membership_token)
    if (claim && claim.pid) {
      const claimEmail = normalizeEmail(claim.email)
      const claimPhone = claim.phone
      if (claimEmail === email && claimPhone === canonicalPhoneDigits(phone)) {
        const claimed = await directusFetch<{ data: PersonRow | null }>(
          event,
          `/items/people/${claim.pid}`,
          {
            accessToken: serverToken,
            query: {
              fields:
                'id,first_name,last_name,email,phone,date_of_birth,membership_status,person_type',
            },
          },
        ).catch(() => null)
        if (claimed?.data) {
          exact = claimed.data
          tokenVerified = true
        }
      }
    }
    if (!exact && form.password) {
      exact = await verifyPasswordClaim(event, serverToken, email, form.password)
      passwordVerified = exact !== null
    }
  }
  if (exact) {
    // A completed form is a claimed profile: the submitted values overwrite
    // the stored row, and every overwrite is tagged for office verification.
    // person_type only ever upgrades (visitor -> member): the public form
    // cannot demote a member, even when the origin answer says visitor.
    const storedResponse = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/people/${exact.id}`, {
      accessToken: serverToken,
      query: {
        fields: [
          'id',
          'first_name',
          'last_name',
          'gender',
          'date_of_birth',
          'phone',
          'email',
          'branch',
          'member_origin',
          'other_area',
          'other_branch',
          'person_type',
          'membership_status',
          'is_youth',
          'guardian',
          'consent_media',
          ...Object.keys(profileFields),
        ].join(','),
      },
    }).catch(() => null)
    const stored = storedResponse?.data ?? {}
    const supersede: Record<string, unknown> = {
      first_name: form.first_name,
      last_name: form.last_name,
      gender: form.gender,
      date_of_birth: form.date_of_birth,
      phone,
      // Omitting the optional email must preserve an email already on the
      // existing record, never blank it.
      email: email || (typeof stored.email === 'string' ? stored.email : null),
      branch: form.member_origin === 'member' ? (branch?.id ?? null) : null,
      member_origin: form.member_origin,
      other_area: form.other_area?.trim() || null,
      other_branch: form.other_branch?.trim() || null,
      consent_media: form.consent_media,
      is_youth: age >= 13 && age <= 35,
      ...profileFields,
    }
    if (form.member_origin === 'member') {
      supersede.person_type = 'member'
      supersede.membership_status = statusForAge(age)
    }
    if (minor && !stored.guardian) {
      const linked = await findPeople(
        event,
        serverToken,
        guardianEmail,
        guardianPhone ?? '',
      )
        .then((rows) =>
          rows.find((row) => {
            const emailMatch = guardianEmail
              ? normalizeEmail(row.email) === guardianEmail
              : false
            const phoneMatch = guardianPhone
              ? normalizePhoneOrNull(row.phone) === guardianPhone
              : false
            return (
              row.id !== exact.id &&
              (emailMatch || phoneMatch) &&
              isEligibleGuardianRow(row)
            )
          }),
        )
        .catch(() => undefined)
      if (linked) {
        supersede.guardian = linked.id
      } else {
        const name = splitName(form.guardian_name ?? '')
        const guardianNowIso = new Date().toISOString()
        try {
          supersede.guardian = await createPerson(event, serverToken, {
            first_name: name.first,
            last_name: name.last,
            gender: 'unspecified',
            phone: guardianPhone,
            email: guardianEmail || null,
            person_type: 'visitor',
            membership_status: 'visitor',
            status: 'active',
            consent_data: true,
            consent_signed_at: guardianNowIso,
            notes: `Guardian for ${form.first_name} ${form.last_name}`,
          })
        } catch {
          // Guardian linking is best-effort on the exact path; the member
          // row still saves and the office links the guardian on review.
        }
      }
    }
    const snapshot = diffProfileSnapshot(stored, supersede, Object.keys(supersede))
    const changed = Object.keys(snapshot)
    let profilePatched = true
    try {
      await directusFetch(event, `/items/people/${exact.id}`, {
        method: 'PATCH',
        accessToken: serverToken,
        body: supersede,
      })
    } catch {
      // The membership is already known; a profile refresh failure must not
      // block the event step. Staff can correct the row from the portal.
      profilePatched = false
    }
    const householdGuardianId =
      profilePatched && typeof supersede.guardian === 'string' && supersede.guardian
        ? supersede.guardian
        : typeof stored.guardian === 'string' && stored.guardian
          ? stored.guardian
          : ''
    if (householdGuardianId) {
      await ensureGuardianHousehold(
        event,
        serverToken,
        exact.id,
        householdGuardianId,
      ).catch(() => null)
    }
    const review =
      changed.length > 0
        ? await flagProfileForReview(event, serverToken, {
            personId: exact.id,
            displayName: `${form.first_name} ${form.last_name}`,
            branchId: typeof supersede.branch === 'string' ? supersede.branch : null,
            changedFields: changed,
            snapshot,
            source: 'membership_intake',
          })
        : { flagged: false, taskId: null }
    await writeWhatsappConsent(
      event,
      serverToken,
      exact.id,
      form.consent_whatsapp,
      minor,
      branch?.id ?? null,
    )
    const account = await ensureMemberUser(
      event,
      serverToken,
      exact.id,
      email,
      form.first_name,
      form.last_name,
      form.password,
    )
    await sendWelcome(event, account.created, exact.id, email, form.first_name)
    return {
      data: {
        person_id: exact.id,
        membership_token: signMembershipToken(event, {
          pid: exact.id,
          email,
          phone: canonicalPhoneDigits(phone),
          tv: true,
        }),
        existing: true,
        password_verified: passwordVerified,
        identity_token_verified: tokenVerified,
        age_group: ageGroupFromAge(age),
        account_created: account.created,
        account_exists: account.exists,
        password_link_sent: account.password_link_sent ?? false,
        profile_review_pending: review.flagged,
        changed_fields: changed,
      },
    }
  }
  if (existing.length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage:
        'A membership may already exist for this email or phone. Contact the church office or use member login.',
      data: {
        code: 'membership_exists',
        // The WordPress one-action flow continues to the event step after
        // this partial-match 409. The one-use Turnstile token was consumed
        // above, so carry a short-lived signed proof for the event call.
        turnstile_receipt: signTurnstileReceipt(event, email, phone),
      },
    })
  }

  let guardianId: string | null = null
  if (minor) {
    let guardianRows: PersonRow[] = []
    try {
      guardianRows = await findPeople(
        event,
        serverToken,
        guardianEmail,
        guardianPhone ?? '',
      )
    } catch {
      throw createError({
        statusCode: 503,
        statusMessage: 'The guardian check is unavailable — try again shortly.',
        data: { code: 'guardian_lookup_failed' },
      })
    }
    const guardianExact = guardianRows.find((row) => {
      const emailMatch = guardianEmail
        ? normalizeEmail(row.email) === guardianEmail
        : false
      const phoneMatch = guardianPhone
        ? normalizePhoneOrNull(row.phone) === guardianPhone
        : false
      return (emailMatch || phoneMatch) && isEligibleGuardianRow(row)
    })
    if (guardianExact) {
      guardianId = guardianExact.id
    } else {
      const name = splitName(form.guardian_name ?? '')
      const nowIso = new Date().toISOString()
      guardianId = await createPerson(event, serverToken, {
        first_name: name.first,
        last_name: name.last,
        gender: 'unspecified',
        phone: guardianPhone,
        email: guardianEmail || null,
        person_type: 'visitor',
        membership_status: 'visitor',
        status: 'active',
        consent_data: true,
        consent_signed_at: nowIso,
        notes: `Guardian for ${form.first_name} ${form.last_name}`,
      })
    }
  }

  const nowIso = new Date().toISOString()
  const createdId = await createPerson(event, serverToken, {
    first_name: form.first_name,
    last_name: form.last_name,
    gender: form.gender,
    email: email || null,
    phone,
    date_of_birth: form.date_of_birth,
    branch: branch?.id ?? null,
    is_entrepreneur: form.employment_status === 'self_employed',
    membership_status: form.member_origin === 'visitor' ? 'visitor' : statusForAge(age),
    member_since: nowIso.slice(0, 10),
    person_type: form.member_origin === 'visitor' ? 'visitor' : 'member',
    is_minor: minor,
    is_youth: age >= 13 && age <= 35,
    guardian: guardianId,
    consent_data: true,
    consent_media: form.consent_media,
    consent_signed_at: nowIso,
    status: 'active',
    ...profileFields,
  })
  if (guardianId) {
    await ensureGuardianHousehold(event, serverToken, createdId, guardianId).catch(
      () => null,
    )
  }

  await writeWhatsappConsent(
    event,
    serverToken,
    createdId,
    form.consent_whatsapp,
    minor,
    branch?.id ?? null,
  )

  const account = await ensureMemberUser(
    event,
    serverToken,
    createdId,
    email,
    form.first_name,
    form.last_name,
    form.password,
  )
  await sendWelcome(event, account.created, createdId, email, form.first_name)

  // A full-form intake is a claimed profile by definition; the office still
  // verifies every new member before trusting the record.
  const intakeReview = await flagProfileForReview(event, serverToken, {
    personId: createdId,
    displayName: `${form.first_name} ${form.last_name}`,
    branchId: branch?.id ?? null,
    changedFields: [],
    source: 'membership_intake',
  })

  return {
    data: {
      person_id: createdId,
      membership_token: signMembershipToken(event, {
        pid: createdId,
        email,
        phone: canonicalPhoneDigits(phone),
        tv: true,
      }),
      existing: false,
      age_group: ageGroupFromAge(age),
      account_created: account.created,
      account_exists: account.exists,
      password_link_sent: account.password_link_sent ?? false,
      profile_review_pending: intakeReview.flagged,
    },
  }
})
