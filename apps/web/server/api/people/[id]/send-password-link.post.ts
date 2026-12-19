import { requireAccessViewer } from '../../../utils/admin-guard'
import { coverageAllowsUser, loadAccessCoverage } from '../../../utils/access-coverage'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import { sendAccountSetupLink } from '../../../utils/account-setup-link'
import { MEMBER_NO_ACCESS_ROLE } from '../../../utils/member-password-reset'

interface PersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
  branch: string | null
}

interface ExistingUser {
  id: string
  email: string | null
  first_name: string | null
  person: string | null
  member_person: string | null
  status: string | null
}

/**
 * POST /api/people/:id/send-password-link — admin action from a person profile.
 * Sends a secure set-password link; creates a No-Access member login first when
 * the person does not have one yet, so existing records can self-serve.
 */
export default defineEventHandler(async (event) => {
  const scope = await requireAccessViewer(event)
  const personId = String(getRouterParam(event, 'id') ?? '')
  if (!personId) {
    throw createError({ statusCode: 400, statusMessage: 'A person id is required' })
  }
  const adminToken = await directusAdminToken(event)
  const personRes = await directusFetch<{ data: PersonRow | null }>(
    event,
    `/items/people/${encodeURIComponent(personId)}`,
    {
      accessToken: adminToken,
      query: { fields: 'id,first_name,last_name,email,branch' },
    },
  ).catch(() => ({ data: null }))
  const person = personRes.data
  if (!person) {
    throw createError({ statusCode: 404, statusMessage: 'Person not found' })
  }
  let branch: { zone?: string | null; area?: string | null } | null = null
  if (person.branch) {
    branch = await directusFetch<{
      data: { zone?: string | null; area?: string | null } | null
    }>(event, `/items/branches/${encodeURIComponent(person.branch)}`, {
      accessToken: adminToken,
      query: { fields: 'zone,area' },
    })
      .then((res) => res.data)
      .catch(() => null)
  }
  const coverage = await loadAccessCoverage(event, scope, adminToken)
  if (
    !coverage.all &&
    !coverageAllowsUser(coverage, {
      branch: person.branch,
      zone: branch?.zone ?? null,
      area: branch?.area ?? null,
    })
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That person is outside the branches you cover',
      data: { code: 'out_of_scope' },
    })
  }
  const email = String(person.email ?? '')
    .trim()
    .toLowerCase()
  if (!email) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'Add an email address to this profile before sending a password link',
    })
  }
  const existingRes = await directusFetch<{ data: ExistingUser[] }>(event, '/users', {
    accessToken: adminToken,
    query: {
      filter: {
        _or: [
          { person: { _eq: personId } },
          { member_person: { _eq: personId } },
          { email: { _eq: email } },
        ],
      },
      fields: 'id,email,first_name,person,member_person,status',
      limit: 5,
    },
  }).catch(() => ({ data: [] as ExistingUser[] }))
  const existing = (existingRes.data ?? []).find(
    (row) =>
      row.person === personId ||
      row.member_person === personId ||
      String(row.email ?? '')
        .trim()
        .toLowerCase() === email,
  )
  let userId = existing?.id ?? ''
  let createdLogin = false
  if (!userId) {
    try {
      const created = await directusFetch<{ data: { id: string } }>(event, '/users', {
        method: 'POST',
        accessToken: adminToken,
        body: {
          email,
          first_name: person.first_name ?? '',
          last_name: person.last_name ?? '',
          role: MEMBER_NO_ACCESS_ROLE,
          staff_role: 'none',
          person: personId,
          status: 'active',
          email_notifications: true,
        },
      })
      userId = String(created.data.id)
      createdLogin = true
    } catch {
      throw createError({
        statusCode: 502,
        statusMessage: 'The portal login could not be created for this person',
        data: { code: 'login_create_failed' },
      })
    }
  }
  try {
    await sendAccountSetupLink(event, {
      personId,
      userId,
      email,
      firstName: person.first_name ?? '',
      adminToken,
    })
  } catch (cause) {
    throw createError({
      statusCode: 502,
      statusMessage:
        cause instanceof Error
          ? cause.message
          : 'Could not send the set-password email. Check the mail settings.',
      data: { code: 'password_link_failed' },
    })
  }
  return { data: { sent: true, email, created_login: createdLogin } }
})
