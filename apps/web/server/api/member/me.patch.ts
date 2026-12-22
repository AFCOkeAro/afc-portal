import { z } from 'zod'
import {
  diffProfileSnapshot,
  isProfileVerificationDue,
  missingProfileFields,
  phoneSchema,
} from '@afc/shared'
import { flagProfileForReview } from '../../utils/profile-review'
import { directusFetch } from '../../utils/directus'
import { readSession } from '../../utils/session'

const GENDERS = ['male', 'female'] as const
const MARITAL = ['single', 'married', 'widowed', 'divorced', 'separated'] as const

function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .optional()
    .or(z.literal(''))
    .transform((value) => (value ? value : null))
}

function optionalEnum<T extends readonly [string, ...string[]]>(values: T) {
  return z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.enum(values as unknown as [string, ...string[]]).optional(),
  )
}

const optionalCoordinate = (min: number, max: number) =>
  z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    z.coerce.number().min(min).max(max).optional(),
  )

/**
 * PATCH /api/member/me — the signed-in member's own profile.
 *
 * The member session supplies the person id; nothing in the body can redirect
 * the write to another record. Only the member-facing fields are accepted —
 * branch, membership status, consent history and staff fields are absent.
 *
 * A save that leaves the record complete also stamps `profile_verified_at`,
 * because editing the details is the annual "still correct" confirmation. A
 * save that still misses a required field is kept (so the member does not lose
 * their work) but is not marked verified.
 */
const schema = z.object({
  first_name: z.string().trim().min(1, 'First name is required').max(120).optional(),
  last_name: z.string().trim().min(1, 'Last name is required').max(120).optional(),
  other_names: optionalText(255),
  gender: optionalEnum(GENDERS),
  date_of_birth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date of birth')
    .optional()
    .or(z.literal('')),
  email: z.string().trim().email('Enter a valid email address').max(255).optional(),
  phone: z
    .string()
    .trim()
    .max(40)
    .optional()
    .or(z.literal(''))
    .transform((value, ctx) => {
      if (!value) return null
      const parsed = phoneSchema.safeParse(value)
      if (!parsed.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter a valid phone number, for example +2348012345678',
        })
        return z.NEVER
      }
      return parsed.data
    }),
  alternate_phone: optionalText(40),
  marital_status: optionalEnum(MARITAL),
  address_house_number: optionalText(120),
  address_street: optionalText(200),
  address_bus_stop: optionalText(200),
  address_landmark: optionalText(200),
  address_lga: optionalText(120),
  address_city: optionalText(120),
  address_state: optionalText(120),
  address_country: optionalText(80),
  address_latitude: optionalCoordinate(-90, 90),
  address_longitude: optionalCoordinate(-180, 180),
  confirm_current: z.boolean().default(false),
})

type ProfilePatch = z.infer<typeof schema>

function readableAddress(row: Record<string, unknown>): string {
  const text = (key: string) => String(row[key] ?? '').trim()
  const street = [text('address_house_number'), text('address_street')]
    .filter(Boolean)
    .join(' ')
  return [
    street,
    text('address_bus_stop') ? `Bus stop: ${text('address_bus_stop')}` : '',
    text('address_landmark') ? `Landmark: ${text('address_landmark')}` : '',
    [text('address_lga'), text('address_city'), text('address_state')]
      .filter(Boolean)
      .join(', '),
    text('address_country') || 'Nigeria',
  ]
    .filter((part) => part !== '')
    .join('\n')
}

const FIELD_KEYS = [
  'first_name',
  'last_name',
  'other_names',
  'gender',
  'date_of_birth',
  'email',
  'phone',
  'alternate_phone',
  'marital_status',
  'address_house_number',
  'address_street',
  'address_bus_stop',
  'address_landmark',
  'address_lga',
  'address_city',
  'address_state',
  'address_country',
  'address_latitude',
  'address_longitude',
] as const

export default defineEventHandler(async (event) => {
  const session = await readSession(event)
  if (!session) {
    throw createError({ statusCode: 401, statusMessage: 'Sign in required' })
  }
  const personId = session.session.user.personId
  if (!personId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This account is not linked to a member record',
    })
  }

  const rawBody = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = schema.safeParse(rawBody)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted fields and save again',
      data: {
        code: 'invalid_profile',
        fields: Object.fromEntries(
          parsed.error.issues.map((issue) => [
            issue.path.join('.') || 'form',
            issue.message,
          ]),
        ),
      },
    })
  }
  const body = parsed.data

  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The member record service is not configured',
    })
  }

  const personResponse = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: serverToken,
      query: {
        fields: [
          'id',
          'email',
          'first_name',
          'last_name',
          'other_names',
          'gender',
          'date_of_birth',
          'phone',
          'alternate_phone',
          'marital_status',
          'address_house_number',
          'address_street',
          'address_bus_stop',
          'address_landmark',
          'address_lga',
          'address_city',
          'address_state',
          'address_country',
          'address_latitude',
          'address_longitude',
          'profile_verified_at',
          'branch',
        ].join(','),
      },
    },
  )
  const existing = personResponse.data
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Member record not found' })
  }

  const updates: Record<string, unknown> = {}
  for (const key of FIELD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(rawBody, key)) continue
    const value = body[key as keyof ProfilePatch]
    updates[key] = value === '' || value === undefined ? null : value
  }

  // An email change must carry the member's login with it, otherwise the next
  // sign-in uses the old address and the member is locked out of the record
  // they just updated.
  const nextEmail =
    typeof updates.email === 'string' ? updates.email.toLowerCase() : undefined
  const currentEmail = String(existing.email ?? '').toLowerCase()
  const emailChanged = Boolean(nextEmail && nextEmail !== currentEmail)
  if (emailChanged) {
    const users = await directusFetch<{
      data: Array<{ id: string; email: string | null; staff_role: string | null }>
    }>(event, '/users', {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({
          _or: [{ person: { _eq: personId } }, { member_person: { _eq: personId } }],
        }),
        fields: 'id,email,staff_role',
        limit: 1,
      },
    })
    const account = users.data?.[0]
    if (account) {
      if (String(account.staff_role ?? 'none') !== 'none') {
        throw createError({
          statusCode: 409,
          statusMessage:
            'This email belongs to a staff account. Contact the church office to change it.',
          data: {
            code: 'account_exists_contact_office',
            fields: { email: 'Contact the church office' },
          },
        })
      }
      const taken = await directusFetch<{ data: Array<{ id: string }> }>(
        event,
        '/users',
        {
          accessToken: serverToken,
          query: {
            filter: JSON.stringify({ email: { _eq: nextEmail } }),
            fields: 'id',
            limit: 1,
          },
        },
      )
      if (taken.data?.[0] && taken.data[0].id !== account.id) {
        throw createError({
          statusCode: 409,
          statusMessage: 'Another account already uses that email address',
          data: { code: 'email_in_use', fields: { email: 'Already in use' } },
        })
      }
      await directusFetch(event, `/users/${account.id}`, {
        method: 'PATCH',
        accessToken: serverToken,
        body: { email: nextEmail, email_verified_at: null },
      })
    }
  }

  if (emailChanged) {
    updates.email_verified_at = null
    updates.email_bounced = false
    updates.email_bounced_at = null
    updates.email_bounce_type = null
    updates.email_bounce_code = null
    updates.email_bounce_reason = null
    updates.email_bounce_address = null
  }
  const merged: Record<string, unknown> = { ...existing, ...updates }
  updates.address = readableAddress(merged) || null

  const missing = missingProfileFields(merged)
  // A complete save is a claimed profile; when the submitted values actually
  // replaced stored ones the overwrite is tagged for office verification.
  // Best-effort like the save itself — a review-tag failure never fails it.
  let reviewPending = Boolean(existing.profile_review_pending)
  if (missing.length === 0) {
    updates.profile_verified_at = new Date().toISOString()
    merged.profile_verified_at = updates.profile_verified_at
    const snapshot = diffProfileSnapshot(existing, merged, FIELD_KEYS)
    const changed = Object.keys(snapshot)
    if (changed.length > 0) {
      const review = await flagProfileForReview(event, serverToken, {
        personId,
        displayName:
          `${String(merged.first_name ?? '').trim()} ${String(merged.last_name ?? '').trim()}`.trim() ||
          'Member',
        branchId:
          typeof existing.branch === 'string' && existing.branch !== ''
            ? existing.branch
            : null,
        changedFields: changed,
        snapshot,
        source: 'member_self_service',
      })
      reviewPending = review.flagged || reviewPending
    }
  }

  await directusFetch(event, `/items/people/${personId}`, {
    method: 'PATCH',
    accessToken: serverToken,
    body: updates,
  })

  return {
    data: {
      complete: missing.length === 0,
      missing_fields: missing,
      verification_due: isProfileVerificationDue(
        (merged.profile_verified_at as string | null) ?? null,
      ),
      needs_update:
        missing.length > 0 ||
        isProfileVerificationDue((merged.profile_verified_at as string | null) ?? null),
      profile_review_pending: reviewPending,
    },
  }
})
