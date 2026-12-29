import { z } from 'zod'
import {
  MEMBER_NO_ACCESS_ROLE,
  MEMBER_PASSWORD_MAX_LENGTH,
  MEMBER_PASSWORD_MIN_LENGTH,
  MEMBER_PASSWORD_RESET_UNAVAILABLE,
  hashMemberResetToken,
  memberResetHashesEqual,
  normalizeMemberEmail,
} from '../../../utils/member-password-reset'
import { directusFetch } from '../../../utils/directus'

/**
 * POST /api/auth/member-password/reset — complete a member set-password
 * (AFC-1314 item 2, parent AFC-1296; ADR-0014). This is BOTH the reset path
 * and the account-claim path: a member who registered before the password
 * field existed provisions their login here (case b).
 *
 * SESSION NOTE (accepted risk, v1): the sealed session cookie is stateless,
 * so an existing cookie stays valid up to its 8h ceiling after a reset. Same
 * bound as the AFC-482 S5 session rule; no cookie-revocation machinery in
 * v1. The member is told to sign in with the new password; a stolen session
 * is bounded by the cookie lifetime, not by this route.
 *
 * ORDER OF OPERATIONS (load-bearing, mirrored by
 * tests/web/member-password-reset.contract.mjs):
 *   1. Present the token; verify by keyed hash (HMAC-sha256(sessionSecret,
 *      token)) with a timing-safe compare — see utils/member-password-reset
 *      for why a per-row salt cannot work for a token that is its own only
 *      lookup key.
 *   2. Staff-collision refusal BEFORE the consume: when the matched user has
 *      staff_role != 'none' or a role other than the No Access role, answer
 *      409 account_exists_contact_office and touch NOTHING — no used_at,
 *      no password (AFC-1314 item 4 parity with membership.post.ts).
 *   3. Atomic single-use + expiry: PATCH the token row with a filter on
 *      token_hash + used_at IS NULL + expires_at > now and require exactly
 *      one updated row. A replay or an expired token matches zero rows and
 *      is refused — the rowcount IS the single-use proof.
 *   4. Only then (a) PATCH the linked user's password via the server
 *      token, or (b) create the login exactly per ensureMemberUser
 *      semantics (No Access role, staff_role none, person link). A failure
 *      here leaves the token consumed; the member requests a fresh link —
 *      the alternative (consume-after-write) would leave a used password
 *      with a still-live token, which is the worse half-open state.
 */

interface ResetTokenRow {
  id: string
  person: string | null
  directus_user?: string | null
  token_hash: string
  expires_at: string
  purpose?: string | null
}

interface PersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
}

interface UserRow {
  id: string
  email: string | null
  role: string | null
  staff_role: string | null
  member_person: string | null
}

const resetSchema = z.object({
  token: z.string().min(1).max(512),
  password: z.string().min(MEMBER_PASSWORD_MIN_LENGTH).max(MEMBER_PASSWORD_MAX_LENGTH),
})

function throwInvalidToken(): never {
  throw createError({
    statusCode: 400,
    statusMessage:
      'This set-password link is not valid. Request a new one from the member sign-in page.',
    data: { code: 'invalid_token' },
  })
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  const pepper = String(config.sessionSecret ?? '')
  if (!serverToken || !pepper) {
    throw createError({
      statusCode: 503,
      statusMessage: MEMBER_PASSWORD_RESET_UNAVAILABLE,
      data: { code: 'member_reset_unavailable' },
    })
  }

  const rawBody = (await readBody<Record<string, unknown>>(event)) ?? {}
  const parsed = resetSchema.safeParse(rawBody)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter a password with at least 8 characters',
      data: {
        code: 'invalid_reset_request',
        fields: {
          password: 'Enter a password with 8 to 128 characters',
        },
      },
    })
  }

  const tokenHash = hashMemberResetToken(parsed.data.token, pepper)

  // 1. The token row, by keyed hash. Timing-safe compare as discipline:
  // the lookup matched the exact digest; the compare pins the rule.
  let row: ResetTokenRow | null
  try {
    const found = await directusFetch<{ data: ResetTokenRow[] }>(
      event,
      '/items/member_password_reset_tokens',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({ token_hash: { _eq: tokenHash } }),
          fields: 'id,person,directus_user,token_hash,expires_at,purpose',
          limit: 1,
        },
      },
    )
    row = found.data?.[0] ?? null
  } catch {
    throwInvalidToken()
  }
  if (!row || !memberResetHashesEqual(tokenHash, row.token_hash)) {
    throwInvalidToken()
  }

  // The person row, read fresh when the token is person-bound. Staff tokens
  // can be user-bound only (admin@afcokearo.org has no people row).
  let person: PersonRow | null = null
  if (row.person) {
    try {
      const personResponse = await directusFetch<{ data: PersonRow }>(
        event,
        `/items/people/${encodeURIComponent(row.person)}`,
        {
          accessToken: serverToken,
          query: { fields: 'id,first_name,last_name,email' },
        },
      )
      person = personResponse.data ?? null
    } catch {
      person = null
    }
  }
  const tokenPurpose = String(row.purpose ?? 'member')
  let email = normalizeMemberEmail(person?.email ?? '')

  let user: UserRow | null = null
  if (tokenPurpose === 'staff' && row.directus_user) {
    try {
      const direct = await directusFetch<{ data: UserRow | null }>(
        event,
        `/users/${encodeURIComponent(row.directus_user)}`,
        {
          accessToken: serverToken,
          query: { fields: 'id,email,role,staff_role,member_person' },
        },
      )
      user = direct.data ?? null
    } catch {
      user = null
    }
  }
  if (tokenPurpose === 'staff' && !user && row.person) {
    try {
      const users = await directusFetch<{ data: UserRow[] }>(event, '/users', {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({
            _or: [
              { person: { _eq: row.person } },
              { member_person: { _eq: row.person } },
            ],
          }),
          fields: 'id,email,role,staff_role,member_person',
          limit: 20,
        },
      })
      user = users.data?.[0] ?? null
    } catch {
      user = null
    }
  }
  if (tokenPurpose === 'staff' && !user && email) {
    try {
      const users = await directusFetch<{ data: UserRow[] }>(event, '/users', {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({ email: { _icontains: email } }),
          fields: 'id,email,role,staff_role,member_person',
          limit: 20,
        },
      })
      user =
        (users.data ?? []).find(
          (candidate) => normalizeMemberEmail(candidate.email) === email,
        ) ?? null
    } catch {
      user = null
    }
  }
  if (tokenPurpose === 'staff') {
    if (!user) throwInvalidToken()
  } else {
    if (!person || !person.email) throwInvalidToken()
    email = normalizeMemberEmail(person.email)
    // 2. Staff-collision check, BEFORE the consume: refuse and touch nothing.
    // The lookup mirrors ensureMemberUser (_icontains catches stored case,
    // the exact normalized match is enforced in code).
    try {
      const users = await directusFetch<{ data: UserRow[] }>(event, '/users', {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({
            _or: [
              { email: { _icontains: email } },
              { member_person: { _eq: row.person } },
            ],
          }),
          fields: 'id,email,role,staff_role,member_person',
          limit: 20,
        },
      })
      user =
        (users.data ?? []).find(
          (candidate) =>
            candidate.member_person === row.person ||
            normalizeMemberEmail(candidate.email) === email,
        ) ?? null
    } catch {
      // Fail closed: if the collision check cannot run, nothing is consumed.
      throw createError({
        statusCode: 502,
        statusMessage:
          'The member service could not check this account. Try again shortly.',
        data: { code: 'reset_check_failed' },
      })
    }
    if (
      user &&
      (String(user.staff_role ?? 'none') !== 'none' ||
        String(user.role ?? '') !== MEMBER_NO_ACCESS_ROLE)
    ) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'This email already belongs to a staff account. Contact the church office to complete set-up.',
        data: { code: 'account_exists_contact_office' },
      })
    }
  }

  // 3. Atomic single-use consume with the expiry in the same filter: the
  // rowcount is the proof. A used or expired token matches zero rows.
  const nowIso = new Date().toISOString()
  let consumed: { data: unknown[] } | null
  try {
    consumed = await directusFetch<{ data: unknown[] }>(
      event,
      '/items/member_password_reset_tokens',
      {
        method: 'PATCH',
        accessToken: serverToken,
        // Directus 11 batch update: the filter rides in the body's `query`,
        // and the write rides in `data`. A URL-string filter returns 400
        // ("value must contain at least one of [query, keys]").
        body: {
          data: { used_at: nowIso },
          query: {
            filter: {
              token_hash: { _eq: tokenHash },
              used_at: { _null: true },
              expires_at: { _gt: nowIso },
            },
          },
        },
      },
    )
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage:
        'The member service could not complete the reset. Try again, or request a new link.',
      data: { code: 'reset_failed' },
    })
  }
  if ((consumed?.data ?? []).length !== 1) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'This set-password link has already been used or has expired. Request a new one.',
      data: { code: 'invalid_or_expired_token' },
    })
  }

  // 4a. Linked member user: set the password.
  if (user) {
    try {
      await directusFetch(event, `/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        accessToken: serverToken,
        body: { password: parsed.data.password },
      })
    } catch {
      throw createError({
        statusCode: 502,
        statusMessage:
          'The password could not be saved. Request a new link and try again.',
        data: { code: 'reset_failed' },
      })
    }
    return { status: 'ok' }
  }

  // 4b. No user yet: provision the login exactly per ensureMemberUser
  // semantics in membership.post.ts (No Access role, staff_role none,
  // person link). This is the branch-assisted claim path (ADR-0014).
  if (!person) throwInvalidToken()
  try {
    await directusFetch(event, '/users', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        email,
        password: parsed.data.password,
        first_name: person.first_name ?? '',
        last_name: person.last_name ?? '',
        role: MEMBER_NO_ACCESS_ROLE,
        staff_role: 'none',
        person: row.person,
        status: 'active',
        email_notifications: true,
      },
    })
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage:
        'Your member login could not be created. Request a new link and try again.',
      data: { code: 'account_provision_failed' },
    })
  }

  return { status: 'ok' }
})
