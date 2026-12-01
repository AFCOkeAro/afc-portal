import type { H3Event } from 'h3'
import { z } from 'zod'
import { DirectusAuthError, directusFetch } from '../../utils/directus'
import { signMembershipToken } from '../../utils/membership-token'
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
const MARITAL = [
  'single',
  'married',
  'widowed',
  'divorced',
  'separated',
  'unspecified',
] as const
const EDUCATION = ['secondary', 'undergraduate', 'postgraduate'] as const
const EMPLOYMENT = ['unemployed', 'employed', 'self_employed'] as const

/** The No Access role every member login carries (see ensureMemberUser). */
const NO_ACCESS_ROLE = 'b9f6ca03-313f-533d-9315-851744a4b21d'

const schema = z.object({
  first_name: z.string().trim().min(1).max(120),
  last_name: z.string().trim().min(1).max(120),
  gender: z.enum(GENDERS),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().min(7).max(40),
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  marital_status: z.enum(MARITAL),
  branch_code: z.string().trim().min(1).max(64),
  education_level: z.enum(EDUCATION),
  employment_status: z.enum(EMPLOYMENT),
  occupation: z.string().trim().max(200).optional().or(z.literal('')),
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

function normalizePhone(value: string | null | undefined): string {
  let digits = String(value ?? '').replace(/\D/g, '')
  if (digits.length === 13 && digits.startsWith('234')) {
    digits = '0' + digits.slice(3)
  }
  return digits
}

function normalizePhoneOrNull(value: string | null | undefined): string | null {
  const digits = normalizePhone(value)
  return digits.length === 11 && digits.startsWith('0') ? digits : null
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

function ageGroupForAge(age: number): 'child' | 'teen' | 'youth' {
  if (age < 13) return 'child'
  if (age < 18) return 'teen'
  return 'youth'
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
    const verdict = (await response.json()) as { success?: boolean }
    ok = verdict?.success === true
  } catch {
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
      fields: 'id,first_name,last_name,email,phone,date_of_birth,membership_status',
      limit: 20,
    },
  })
  return response.data ?? []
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
}

/**
 * Create the member's Directus login. The account carries the No Access role
 * and staff_role none: the member portal reads through the server token and
 * never needs a Directus grant. `person` is the link the member session uses
 * to find its own record.
 */
async function ensureMemberUser(
  event: H3Event,
  serverToken: string,
  personId: string,
  email: string,
  firstName: string,
  lastName: string,
  password: string | undefined,
): Promise<MemberAccountResult> {
  if (!password) return { created: false, exists: false }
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
    return { created: false, exists: true }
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
  branchId: string,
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
  const branch = branchResponse.data?.[0]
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

  const exact = existing.find(
    (row) =>
      normalizeEmail(row.email) === email &&
      normalizePhoneOrNull(row.phone) === phone &&
      normalizeEmail(row.last_name) === normalizeEmail(form.last_name),
  )
  if (exact) {
    await writeWhatsappConsent(
      event,
      serverToken,
      exact.id,
      form.consent_whatsapp,
      minor,
      branch.id,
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
    return {
      data: {
        person_id: exact.id,
        membership_token: signMembershipToken(event, {
          pid: exact.id,
          email,
          phone,
          tv: true,
        }),
        existing: true,
        age_group: ageGroupForAge(age),
        account_created: account.created,
        account_exists: account.exists,
      },
    }
  }
  if (existing.length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage:
        'A membership may already exist for this email or phone. Contact the church office or use member login.',
      data: { code: 'membership_exists' },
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
      return emailMatch || phoneMatch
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
    email,
    phone,
    date_of_birth: form.date_of_birth,
    marital_status: form.marital_status,
    branch: branch.id,
    education_level: form.education_level,
    employment_status: form.employment_status,
    occupation: form.occupation || null,
    is_entrepreneur: form.employment_status === 'self_employed',
    membership_status: statusForAge(age),
    member_since: nowIso.slice(0, 10),
    person_type: 'member',
    is_minor: minor,
    is_youth: age >= 13 && age <= 35,
    guardian: guardianId,
    consent_data: true,
    consent_media: form.consent_media,
    consent_signed_at: nowIso,
    status: 'active',
  })

  await writeWhatsappConsent(
    event,
    serverToken,
    createdId,
    form.consent_whatsapp,
    minor,
    branch.id,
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

  return {
    data: {
      person_id: createdId,
      membership_token: signMembershipToken(event, {
        pid: createdId,
        email,
        phone,
        tv: true,
      }),
      existing: false,
      age_group: ageGroupForAge(age),
      account_created: account.created,
      account_exists: account.exists,
    },
  }
})
