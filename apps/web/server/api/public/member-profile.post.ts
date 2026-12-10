import type { H3Event } from 'h3'
import { z } from 'zod'
import { matchIdentityPerson, type IdentityCandidate } from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import { hasValidWpServerKey } from '../../utils/wp-server-key'
import { findLogin } from '../../utils/registration-identity'
import { MEMBER_NO_ACCESS_ROLE } from '../../utils/member-password-reset'
import { signMembershipToken } from '../../utils/membership-token'
import {
  checkPublicRateLimit,
  evictExpiredPublicRateLimitBuckets,
  resolveRateLimitKey,
} from '../../utils/public-rate-limit'

/**
 * POST /api/public/member-profile — password-gated record fetch for the
 * public event form (step 1b).
 *
 * After step 0 reports an exact surname+contact hit, the visitor proves
 * ownership with their member password (verify) or mints their first login
 * (create). Either way the response carries the stored profile so step 1
 * opens pre-filled for review instead of blank.
 *
 * - verify: a member login must already exist for the email; a wrong
 *   password (or none) is a 401. No login yet is a 409 no_login.
 * - create: only when no login exists for the record; an existing login is
 *   a 409 has_login. The new account carries the No Access role and
 *   staff_role none, exactly like membership signup.
 *
 * Ownership basis is the exact contact match (surname + email + phone all
 * equal one stored row) — the same bar the membership route already uses
 * before it overwrites a record. Turnstile-verified and rate-limited like
 * the other public identity routes; the response never carries secrets.
 */

const schema = z.object({
  surname: z.string().trim().min(1).max(120),
  first_name: z.string().trim().max(120).optional().default(''),
  email: z.string().trim().max(255),
  phone: z.string().trim().max(32),
  password: z.string().min(8).max(200),
  intent: z.enum(['verify', 'create']),
  turnstile_token: z.string().optional().default(''),
})

let requestsSinceEviction = 0

async function verifyTurnstile(event: H3Event, token: string): Promise<void> {
  // Server-to-server trust (single-Turnstile WP form): the church website
  // holds the internal key and presents it on these pre-check calls, so a
  // human solves exactly one challenge at submit. Direct browser calls still
  // need a user token — the key is never exposed to the browser.
  if (hasValidWpServerKey(event)) return
  const config = useRuntimeConfig(event)
  const secret = String(config.turnstileSecretKey ?? '')
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw createError({
        statusCode: 503,
        statusMessage:
          'Human verification is not configured for this deployment. The public registration form is closed.',
        data: { code: 'bot_verification_unavailable' },
      })
    }
    return
  }
  if (!token) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Complete the human verification and try again',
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
      console.warn(
        JSON.stringify({
          event: 'turnstile_rejected',
          route: 'member-profile',
          http: response.status,
          codes: verdict?.['error-codes'] ?? [],
        }),
      )
    }
  } catch {
    console.warn(
      JSON.stringify({
        event: 'turnstile_rejected',
        route: 'member-profile',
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

const PROFILE_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'other_names',
  'gender',
  'date_of_birth',
  'phone',
  'email',
  'marital_status',
  'member_origin',
  'other_area',
  'other_branch',
  'branch',
  'education_level',
  'primary_level',
  'secondary_level',
  'secondary_department',
  'post_secondary_status',
  'post_secondary_level',
  'undergraduate_level',
  'admission_year',
  'course_of_study',
  'institution',
  'graduation_year',
  'post_tertiary_status',
  'employment_status',
  'occupation',
  'years_experience',
  'alternate_phone',
  'address_house_number',
  'address_street',
  'address_bus_stop',
  'address_landmark',
  'address_lga',
  'address_city',
  'address_state',
  'address_country',
  'guardian',
  'consent_data',
  'consent_media',
].join(',')

function splitPhone(digits: string): { country: string; local: string } {
  const compact = String(digits ?? '').replace(/\D/g, '')
  if (compact.length > 10 && compact.startsWith('234')) {
    return { country: '+234', local: compact.slice(3) }
  }
  return { country: '+234', local: compact }
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The public registration form is not configured.',
      data: { code: 'member_profile_unavailable' },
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
      statusMessage: 'Enter your details and a password of at least 8 characters',
      data: {
        code: 'invalid_profile_request',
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

  await verifyTurnstile(event, form.turnstile_token ?? '')

  const contact = {
    surname: form.surname,
    firstName: form.first_name ?? '',
    phone: form.phone,
    email: form.email,
  }
  const candidates = await directusFetch<{ data: IdentityCandidate[] }>(
    event,
    '/items/people',
    {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({
          _and: [
            { last_name: { _icontains: contact.surname } },
            {
              _or: [
                { email: { _icontains: contact.email } },
                {
                  phone: {
                    _icontains: String(contact.phone).replace(/\D/g, '').slice(-7),
                  },
                },
              ],
            },
          ],
        }),
        fields: 'id,first_name,last_name,phone,email',
        limit: 20,
      },
    },
  )
    .then((response) => response.data ?? [])
    .catch(() => {
      throw createError({
        statusCode: 503,
        statusMessage: 'The membership check is unavailable — try again shortly.',
        data: { code: 'member_profile_lookup_failed' },
      })
    })
  const match = matchIdentityPerson(candidates, contact)
  if (match.status !== 'one') {
    throw createError({
      statusCode: 409,
      statusMessage:
        'We could not single out your record — sign in on the member portal or contact the church office.',
      data: { code: 'member_profile_ambiguous' },
    })
  }
  const personId = String(match.person.id)

  const login = await findLogin(event, serverToken, personId, form.email)

  if (form.intent === 'verify') {
    if (!login) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'No member login exists for this record yet — create one below instead.',
        data: { code: 'no_login' },
      })
    }
    if (
      String(login.staff_role ?? 'none') !== 'none' ||
      String(login.role ?? '') !== MEMBER_NO_ACCESS_ROLE
    ) {
      throw createError({
        statusCode: 403,
        statusMessage:
          'This email belongs to a staff account. Contact the church office to continue.',
        data: { code: 'account_exists_contact_office' },
      })
    }
    const auth = await directusFetch<{ data: { access_token: string } }>(
      event,
      '/auth/login',
      {
        method: 'POST',
        body: { email: form.email, password: form.password },
      },
    ).catch(() => null)
    if (!auth?.data?.access_token) {
      throw createError({
        statusCode: 401,
        statusMessage: 'That password does not match our records — try again.',
        data: { code: 'invalid_login' },
      })
    }
  } else {
    if (login) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'A member login already exists for this record — enter its password instead.',
        data: { code: 'has_login' },
      })
    }
    try {
      await directusFetch(event, '/users', {
        method: 'POST',
        accessToken: serverToken,
        body: {
          email: form.email,
          password: form.password,
          first_name: String(match.person.first_name ?? ''),
          last_name: String(match.person.last_name ?? ''),
          role: MEMBER_NO_ACCESS_ROLE,
          staff_role: 'none',
          person: personId,
          status: 'active',
          email_notifications: true,
        },
      })
    } catch {
      throw createError({
        statusCode: 502,
        statusMessage: 'The login could not be created — try again shortly.',
        data: { code: 'member_login_create_failed' },
      })
    }
  }

  const stored = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/people/${personId}`,
    { accessToken: serverToken, query: { fields: PROFILE_FIELDS } },
  )
    .then((response) => response.data)
    .catch(() => null)
  if (!stored) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Your record could not be loaded — try again shortly.',
      data: { code: 'member_profile_unavailable' },
    })
  }

  let branchCode: string | null = null
  if (stored.branch) {
    const branchRow = await directusFetch<{ data: { code: string | null }[] }>(
      event,
      '/items/branches',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({ id: { _eq: String(stored.branch) } }),
          fields: 'code',
          limit: 1,
        },
      },
    ).catch(() => null)
    branchCode = branchRow?.data?.[0]?.code ?? null
  }

  const phone = splitPhone(String(stored.phone ?? ''))
  const alternate = splitPhone(String(stored.alternate_phone ?? ''))
  const text = (value: unknown): string | null => {
    const trimmed = String(value ?? '').trim()
    return trimmed === '' ? null : trimmed
  }

  // Guardian details live on the linked guardian row, not on the member.
  // Registration-scoped notes (allergies, medical, emergency contacts,
  // WhatsApp consent) live on event registrations and consent records, so
  // they are intentionally absent here: prefill covers the membership
  // profile, never the event payload.
  let guardianName: string | null = null
  let guardianPhone: string | null = null
  let guardianPhoneCountry = '+234'
  let guardianEmail: string | null = null
  if (stored.guardian) {
    const guardianRow = await directusFetch<{ data: Record<string, unknown> | null }>(
      event,
      `/items/people/${String(stored.guardian)}`,
      {
        accessToken: serverToken,
        query: { fields: 'id,first_name,last_name,phone,email' },
      },
    )
      .then((response) => response.data)
      .catch(() => null)
    if (guardianRow) {
      guardianName =
        [guardianRow.first_name, guardianRow.last_name]
          .map((part) => String(part ?? '').trim())
          .filter(Boolean)
          .join(' ') || null
      const guardianDigits = splitPhone(String(guardianRow.phone ?? ''))
      guardianPhone = guardianDigits.local || null
      guardianPhoneCountry = guardianDigits.country
      guardianEmail = text(guardianRow.email)
    }
  }
  return {
    data: {
      has_login: true,
      person_id: personId,
      // AFC-1452: a signed, 30-minute claim minted AFTER the password proof.
      // The membership step (POST /api/public/membership) honours it as
      // ownership evidence when the prefilled details are edited and the
      // contact no longer matches the record exactly — so the WP flow stays
      // one-pass end to end instead of dead-ending at 409 membership_exists
      // right after the member just proved who they are. Same claim shape
      // the membership route itself issues; the event step still requires
      // the membership step to complete.
      membership_token: signMembershipToken(event, {
        pid: personId,
        email: form.email.trim().toLowerCase(),
        phone: String(form.phone).replace(/\D/g, ''),
        tv: true,
      }),
      profile: {
        first_name: text(stored.first_name),
        last_name: text(stored.last_name),
        other_names: text(stored.other_names),
        gender: text(stored.gender),
        date_of_birth: text(stored.date_of_birth),
        email: text(stored.email),
        phone: phone.local || null,
        phone_country: phone.country,
        alternate_phone: alternate.local || null,
        alternate_phone_country: alternate.country,
        marital_status: text(stored.marital_status),
        member_origin: text(stored.member_origin),
        other_area: text(stored.other_area),
        other_branch: text(stored.other_branch),
        branch_code: branchCode,
        education_level: text(stored.education_level),
        primary_level: text(stored.primary_level),
        secondary_level: text(stored.secondary_level),
        secondary_department: text(stored.secondary_department),
        post_secondary_status: text(stored.post_secondary_status),
        post_secondary_level: text(stored.post_secondary_level),
        undergraduate_level: text(stored.undergraduate_level),
        admission_year: stored.admission_year ?? null,
        course_of_study: text(stored.course_of_study),
        institution: text(stored.institution),
        graduation_year: stored.graduation_year ?? null,
        post_tertiary_status: text(stored.post_tertiary_status),
        employment_status: text(stored.employment_status),
        occupation: text(stored.occupation),
        years_experience: stored.years_experience ?? null,
        address_house_number: text(stored.address_house_number),
        address_street: text(stored.address_street),
        address_bus_stop: text(stored.address_bus_stop),
        address_landmark: text(stored.address_landmark),
        address_lga: text(stored.address_lga),
        address_city: text(stored.address_city),
        address_state: text(stored.address_state),
        address_country: text(stored.address_country),
        guardian_name: guardianName,
        guardian_phone: guardianPhone,
        guardian_phone_country: guardianPhoneCountry,
        guardian_email: guardianEmail,
        consent_data: stored.consent_data ?? null,
        consent_media: stored.consent_media ?? null,
      },
    },
  }
})
