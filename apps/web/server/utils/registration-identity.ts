/**
 * Registration identity resolution for the public event form (AFC-1403).
 *
 * The form collects surname, first name, phone and email. When the surname
 * plus a contact channel matches exactly one stored person, the event
 * registration links to that record and the owner gets a set-password link
 * (new login) or a sign-in pointer (existing login). When nothing matches,
 * a membership record is created prefilled from the form and the newcomer
 * gets a welcome email with the login link. The event seat is ALWAYS
 * created — identity work is best-effort and never blocks registration.
 *
 * Anti-enumeration: matching runs only after a fully valid submit behind
 * Turnstile, and a partial probe matches nothing (matchIdentityPerson
 * requires the full surname plus a channel). The messages below reveal
 * existence to someone who already knows the person's details — the same
 * trade the worker-claim match card already makes.
 */
import { randomBytes } from 'node:crypto'
import {
  hasMatchableContact,
  matchIdentityPerson,
  normalizeEmail,
  normalizePhoneDigits,
  normalizeSurname,
  type IdentityCandidate,
} from '@afc/shared'
import { directusFetch } from './directus'
import {
  memberMailTransportConfigured,
  sendMemberPasswordResetEmail,
  sendMemberWelcomeEmail,
} from './member-mail'
import {
  hashMemberResetToken,
  MEMBER_NO_ACCESS_ROLE,
  MEMBER_PASSWORD_RESET_EXPIRY_MINUTES,
  randomMemberResetToken,
} from './member-password-reset'
import {
  MEMBER_SETUP_WHATSAPP_LANG,
  resolveWhatsappEnv,
  sendMemberSetupWhatsappTemplate,
} from './whatsapp-transport'
import { flagProfileForReview } from './profile-review'
import { signEmailConfirmToken } from './email-confirm'
import { ensureGuardianHousehold, isEligibleGuardianRow } from './guardian-household'

export type RegistrationIdentityStatus =
  'member-claim' | 'linked' | 'created' | 'ambiguous' | 'unmatched'

export interface RegistrationIdentity {
  status: RegistrationIdentityStatus
  /** Linked or created person id. Null when nothing was resolved. */
  pid: string | null
  /** A set-password email went out (new login minted). */
  loginEmailSent: boolean
  /** A welcome email went out (new membership + login). */
  welcomeEmailSent: boolean
  /** The person already had a login — point at sign-in, send nothing. */
  accountExists: boolean
  /** Human next-step copy for the success panel. Never a raw error. */
  message: string
}

export const IDENTITY_UNMATCHED: RegistrationIdentity = {
  status: 'unmatched',
  pid: null,
  loginEmailSent: false,
  welcomeEmailSent: false,
  accountExists: false,
  message:
    'Your event place is booked. The church office will link your membership record.',
}

interface IdentityForm {
  firstName: string
  surname: string
  gender: string
  phone: string
  email: string
  dateOfBirth: string
  ageGroup: string
  branchId: string | null
  guardianName: string
  guardianPhone: string
  guardianEmail: string
  consentWhatsapp: boolean
}

type DirectusEvent = Parameters<typeof directusFetch>[0]

async function findCandidates(
  event: DirectusEvent,
  serverToken: string,
  contact: { surname: string; phone: string; email: string },
): Promise<IdentityCandidate[]> {
  const clauses: Record<string, unknown>[] = []
  if (contact.email !== '') clauses.push({ email: { _icontains: contact.email } })
  const digits = normalizePhoneDigits(contact.phone)
  if (digits.length >= 7) clauses.push({ phone: { _icontains: digits.slice(-7) } })
  if (clauses.length === 0) return []
  // Surname prefilter keeps the set small; the exact normalized equality in
  // matchIdentityPerson stays authoritative.
  const response = await directusFetch<{ data: IdentityCandidate[] }>(
    event,
    '/items/people',
    {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({
          _and: [{ last_name: { _icontains: contact.surname } }, { _or: clauses }],
        }),
        fields: 'id,first_name,last_name,phone,email,gender',
        limit: 20,
      },
    },
  ).catch(() => null)
  return response?.data ?? []
}

interface LoginAccount {
  id: string
  role: string | null
  staff_role: string | null
  person: string | null
  member_person: string | null
}

export async function findLogin(
  event: DirectusEvent,
  serverToken: string,
  personId: string,
  email: string,
): Promise<LoginAccount | null> {
  const or: Record<string, unknown>[] = [
    { person: { _eq: personId } },
    { member_person: { _eq: personId } },
  ]
  if (email !== '') or.push({ email: { _eq: email } })
  const found = await directusFetch<{ data: LoginAccount[] }>(event, '/users', {
    accessToken: serverToken,
    query: {
      filter: JSON.stringify({ _or: or }),
      fields: 'id,role,staff_role,person,member_person',
      limit: 5,
    },
  }).catch(() => null)
  return found?.data?.[0] ?? null
}

function isStaffAccount(row: LoginAccount): boolean {
  return (
    String(row.staff_role ?? 'none') !== 'none' ||
    String(row.role ?? '') !== MEMBER_NO_ACCESS_ROLE
  )
}

/**
 * Mint a member login plus a set-password link. Sends the reset email only
 * when the login is newly created — a retry that finds an existing login
 * sends nothing, so replays never double-mail.
 */
async function provisionLogin(
  event: DirectusEvent,
  serverToken: string,
  siteUrl: string,
  person: { id: string; firstName: string; lastName: string },
  email: string,
  phone: string,
): Promise<{
  created: boolean
  exists: boolean
  resetSent: boolean
  resetUrl: string | null
  resetWhatsappSent: boolean
  collision: boolean
}> {
  const none = {
    created: false,
    exists: false,
    resetSent: false,
    resetUrl: null,
    resetWhatsappSent: false,
    collision: false,
  }
  if (email === '') return none
  const existing = await findLogin(event, serverToken, person.id, email).catch(() => null)
  if (existing) {
    if (isStaffAccount(existing)) return { ...none, collision: true }
    const linked =
      String(existing.person ?? '') === person.id ||
      String(existing.member_person ?? '') === person.id
    return { ...none, exists: true, collision: !linked }
  }
  try {
    await directusFetch(event, '/users', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        email,
        password: randomBytes(24).toString('base64url'),
        first_name: person.firstName,
        last_name: person.lastName,
        role: MEMBER_NO_ACCESS_ROLE,
        staff_role: 'none',
        person: person.id,
        status: 'active',
        email_notifications: true,
      },
    })
  } catch {
    return none
  }
  // Same set-password link as the member reset flow: one live token,
  // HMAC-stored, 60 minutes. A mail failure keeps the login — the owner
  // can always use Forgot password.
  let resetSent: boolean
  let resetToken = ''
  let resetUrl: string | null = null
  try {
    const config = useRuntimeConfig(event)
    await directusFetch(event, '/items/member_password_reset_tokens', {
      method: 'DELETE',
      accessToken: serverToken,
      query: { filter: JSON.stringify({ person: { _eq: person.id } }) },
    }).catch(() => null)
    resetToken = randomMemberResetToken()
    resetUrl = `${siteUrl}/member/reset?token=${resetToken}`
    const requestedAt = new Date()
    await directusFetch(event, '/items/member_password_reset_tokens', {
      method: 'POST',
      accessToken: serverToken,
      body: {
        person: person.id,
        token_hash: hashMemberResetToken(resetToken, String(config.sessionSecret ?? '')),
        requested_at: requestedAt.toISOString(),
        expires_at: new Date(
          requestedAt.getTime() + MEMBER_PASSWORD_RESET_EXPIRY_MINUTES * 60 * 1000,
        ).toISOString(),
      },
    })
    await sendMemberPasswordResetEmail(event, {
      to: email,
      firstName: person.firstName,
      resetUrl: String(resetUrl ?? ''),
    })
    resetSent = true
  } catch {
    resetSent = false
  }
  // Same link over WhatsApp when we have a reachable number: the approved
  // set-password template carries the name in the body and the token as
  // the URL-button variable. Best-effort only — a miss never fails the
  // registration, and the email/Forgot-password paths still deliver it.
  let resetWhatsappSent = false
  if (resetToken !== '' && resetUrl !== null) {
    try {
      const whatsappEnv = resolveWhatsappEnv(useRuntimeConfig(event))
      if (whatsappEnv !== null) {
        const templateRow = await directusFetch<{
          data: Array<{ provider_template_id: string | null }>
        }>(event, '/items/message_templates', {
          accessToken: serverToken,
          query: {
            filter: JSON.stringify({
              key: { _eq: 'member_setup_link_wa' },
              channel: { _eq: 'whatsapp' },
              active: { _eq: true },
            }),
            fields: 'provider_template_id',
            limit: 1,
          },
        }).catch(() => null)
        const providerName = String(
          templateRow?.data?.[0]?.provider_template_id ?? '',
        ).trim()
        if (providerName !== '') {
          const outcome = await sendMemberSetupWhatsappTemplate({
            env: whatsappEnv,
            sendKey: `member-setup:${person.id}`,
            to: phone,
            firstName: person.firstName,
            setupToken: resetToken,
            templateName: providerName,
            language: MEMBER_SETUP_WHATSAPP_LANG,
          })
          resetWhatsappSent = outcome.accepted
        }
      }
    } catch {
      resetWhatsappSent = false
    }
  }
  return {
    created: true,
    exists: false,
    resetSent,
    resetUrl,
    resetWhatsappSent,
    collision: false,
  }
}

async function sendWelcome(
  event: DirectusEvent,
  siteUrl: string,
  personId: string,
  email: string,
  firstName: string,
): Promise<boolean> {
  if (!memberMailTransportConfigured()) return false
  const config = useRuntimeConfig(event)
  const confirmUrl =
    `${siteUrl}/api/public/email-confirm?token=` +
    signEmailConfirmToken(String(config.sessionSecret ?? ''), personId, email)
  try {
    await sendMemberWelcomeEmail(event, {
      to: email,
      firstName,
      loginUrl: `${siteUrl}/member/login`,
      memberUrl: `${siteUrl}/member`,
      confirmUrl,
    })
    return true
  } catch {
    return false
  }
}

function splitName(value: string): { first: string; last: string } {
  const parts = value.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { first: 'Guardian', last: 'Unknown' }
  if (parts.length === 1) return { first: parts[0]!, last: 'Unknown' }
  return { first: parts[0]!, last: parts.slice(1).join(' ') }
}

interface GuardianCandidate {
  id: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  email: string | null
  date_of_birth: string | null
  is_minor: boolean | null
  status: string | null
}

/** Best-effort guardian link-or-create for a minor. Never throws. */
async function linkGuardian(
  event: DirectusEvent,
  serverToken: string,
  form: IdentityForm,
  childName: string,
): Promise<string | null> {
  const email = normalizeEmail(form.guardianEmail)
  const phone = normalizePhoneDigits(form.guardianPhone)
  if (email === '' && phone === '') return null
  try {
    const clauses: Record<string, unknown>[] = []
    if (email !== '') clauses.push({ email: { _icontains: email } })
    if (phone.length >= 7) clauses.push({ phone: { _icontains: phone.slice(-7) } })
    const rows = await directusFetch<{ data: GuardianCandidate[] }>(
      event,
      '/items/people',
      {
        accessToken: serverToken,
        query: {
          filter: JSON.stringify({ _or: clauses }),
          fields: 'id,first_name,last_name,phone,email,date_of_birth,is_minor,status',
          limit: 10,
        },
      },
    ).catch(() => null)
    const hit = (rows?.data ?? []).find((row) => {
      const emailHit = email !== '' && normalizeEmail(row.email) === email
      const phoneHit = phone !== '' && normalizePhoneDigits(row.phone) === phone
      return (emailHit || phoneHit) && isEligibleGuardianRow(row)
    })
    if (hit) return hit.id
    const name = splitName(form.guardianName)
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/people',
      {
        method: 'POST',
        accessToken: serverToken,
        body: {
          first_name: name.first,
          last_name: name.last,
          gender: 'unspecified',
          phone: phone === '' ? null : form.guardianPhone.trim(),
          email: email === '' ? null : email,
          person_type: 'visitor',
          membership_status: 'visitor',
          status: 'active',
          consent_data: true,
          consent_signed_at: new Date().toISOString(),
          notes: `Guardian for ${childName}`,
        },
      },
    ).catch(() => null)
    return created?.data?.id ?? null
  } catch {
    return null
  }
}

/**
 * Resolve the identity behind an event registration. Match (surname + a
 * channel) links + provisions; no match creates the membership prefilled
 * from the form and provisions; ambiguity links nothing. Every failure
 * degrades to `unmatched` — the caller always creates the event seat.
 */
export async function resolveRegistrationIdentity(
  event: DirectusEvent,
  serverToken: string,
  siteUrl: string,
  form: IdentityForm,
): Promise<RegistrationIdentity> {
  const surname = normalizeSurname(form.surname)
  const email = normalizeEmail(form.email)
  const phone = normalizePhoneDigits(form.phone)
  const contact = { surname, firstName: form.firstName, phone, email }
  try {
    if (!hasMatchableContact(contact)) {
      return IDENTITY_UNMATCHED
    }
    const candidates = await findCandidates(event, serverToken, {
      surname: form.surname,
      phone: form.phone,
      email: form.email,
    })
    const match = matchIdentityPerson(candidates, contact)

    if (match.status === 'many') {
      return {
        ...IDENTITY_UNMATCHED,
        status: 'ambiguous',
        message:
          'Your event place is booked. We found more than one possible record, so the church office will link the right one.',
      }
    }

    if (match.status === 'one') {
      const person = match.person
      if (
        (form.gender === 'male' || form.gender === 'female') &&
        (!person.gender ||
          String(person.gender).trim() === '' ||
          String(person.gender).trim().toLowerCase() === 'unspecified')
      ) {
        await directusFetch(
          event,
          `/items/people/${encodeURIComponent(String(person.id))}`,
          {
            method: 'PATCH',
            accessToken: serverToken,
            body: { gender: form.gender },
          },
        ).catch(() => null)
      }
      const firstName = String(person.first_name ?? form.firstName).trim() || 'there'
      const provision = await provisionLogin(
        event,
        serverToken,
        siteUrl,
        {
          id: person.id,
          firstName,
          lastName: String(person.last_name ?? form.surname).trim(),
        },
        email,
        phone,
      )
      if (provision.collision) {
        return {
          ...IDENTITY_UNMATCHED,
          status: 'linked',
          pid: person.id,
          message:
            'Your event place is booked. This record is tied to another account — contact the church office to sort out sign-in.',
        }
      }
      if (provision.created && provision.resetSent) {
        return {
          status: 'linked',
          pid: person.id,
          loginEmailSent: true,
          welcomeEmailSent: false,
          accountExists: false,
          message: `We found your church record. We have emailed ${email} a link to set your password — use it to review and update your details. Your event place is booked.`,
        }
      }
      if (provision.created) {
        return {
          status: 'linked',
          pid: person.id,
          loginEmailSent: false,
          welcomeEmailSent: false,
          accountExists: false,
          message:
            'We found your church record and booked your place. Your sign-in email could not be sent — use Forgot password on the member login page.',
        }
      }
      return {
        status: 'linked',
        pid: person.id,
        loginEmailSent: false,
        welcomeEmailSent: false,
        accountExists: true,
        message:
          'We found your church record and booked your place. Sign in at the member portal to manage your registration — or use Forgot password if you never set one.',
      }
    }

    // No match: create the membership prefilled from the first screen.
    const minor =
      form.ageGroup === 'child' ||
      form.ageGroup === 'teen' ||
      (form.dateOfBirth.trim() !== '' &&
        Date.now() - Date.parse(`${form.dateOfBirth}T00:00:00Z`) <
          18 * 365.25 * 24 * 3600 * 1000)
    const childName = `${form.firstName} ${form.surname}`.trim() || 'the registrant'
    const guardianId =
      minor && (form.guardianName.trim() !== '' || email !== '' || phone !== '')
        ? await linkGuardian(event, serverToken, form, childName)
        : null
    const nowIso = new Date().toISOString()
    const created = await directusFetch<{ data: { id: string } | null }>(
      event,
      '/items/people',
      {
        method: 'POST',
        accessToken: serverToken,
        body: {
          first_name: form.firstName.trim(),
          last_name: form.surname.trim(),
          gender: form.gender === 'male' || form.gender === 'female' ? form.gender : null,
          email: email === '' ? null : email,
          phone: phone === '' ? null : form.phone.trim(),
          date_of_birth: form.dateOfBirth.trim() !== '' ? form.dateOfBirth.trim() : null,
          branch: form.branchId,
          membership_status: 'member',
          member_since: nowIso.slice(0, 10),
          person_type: 'member',
          is_minor: minor,
          guardian: guardianId,
          // The event form collects no data-consent checkbox: the office
          // verifies this record before trusting it (flagged below).
          consent_data: false,
          status: 'active',
          member_origin: 'member',
          notes: 'Auto-created from public event registration.',
        },
      },
    ).catch(() => null)
    const pid = created?.data?.id ?? null
    if (!pid) return IDENTITY_UNMATCHED
    if (guardianId) {
      await ensureGuardianHousehold(event, serverToken, pid, guardianId).catch(() => null)
    }
    await flagProfileForReview(event, serverToken, {
      personId: pid,
      displayName: childName,
      branchId: form.branchId,
      changedFields: [],
      source: 'membership_intake',
    }).catch(() => null)
    const provision = await provisionLogin(
      event,
      serverToken,
      siteUrl,
      {
        id: pid,
        firstName: form.firstName.trim() || 'there',
        lastName: form.surname.trim(),
      },
      email,
      form.phone,
    )
    const welcomeEmailSent =
      provision.created && email !== ''
        ? await sendWelcome(event, siteUrl, pid, email, form.firstName.trim() || 'there')
        : false
    if (email === '') {
      return {
        status: 'created',
        pid,
        loginEmailSent: false,
        welcomeEmailSent: false,
        accountExists: provision.exists,
        message:
          'Welcome — your membership record is created and your event place is booked. No email was given, so contact the church office to add one and set up sign-in.',
      }
    }
    if (provision.created && (provision.resetSent || welcomeEmailSent)) {
      return {
        status: 'created',
        pid,
        loginEmailSent: provision.resetSent,
        welcomeEmailSent,
        accountExists: false,
        message: `Welcome — your membership record is created and your event place is booked. Check ${email} for your sign-in link, then watch for the ticket email with your code and team.`,
      }
    }
    return {
      status: 'created',
      pid,
      loginEmailSent: provision.resetSent,
      welcomeEmailSent,
      accountExists: provision.exists,
      message:
        'Welcome — your membership record is created and your event place is booked. Your sign-in email could not be sent — use Forgot password on the member login page.',
    }
  } catch {
    return IDENTITY_UNMATCHED
  }
}
