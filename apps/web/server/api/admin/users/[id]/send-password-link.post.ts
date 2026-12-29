import { requireAccessViewer } from '../../../../utils/admin-guard'
import { coverageAllowsUser, loadAccessCoverage } from '../../../../utils/access-coverage'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { sendAccountSetupLink } from '../../../../utils/account-setup-link'

interface TargetUser {
  id: string
  email: string | null
  first_name: string | null
  last_name: string | null
  person: string | null
  member_person: string | null
  status: string | null
  branch: string | null
  zone: string | null
  area: string | null
}

/** POST /api/admin/users/:id/send-password-link — email a secure staff reset link. */
export default defineEventHandler(async (event) => {
  const scope = await requireAccessViewer(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A user id is required' })
  }
  const adminToken = await directusAdminToken(event)
  const userRes = await directusFetch<{ data: TargetUser | null }>(
    event,
    `/users/${encodeURIComponent(id)}`,
    {
      accessToken: adminToken,
      query: {
        fields:
          'id,email,first_name,last_name,person,member_person,status,branch,zone,area',
      },
    },
  ).catch(() => ({ data: null }))
  const user = userRes.data
  if (!user) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }
  const coverage = await loadAccessCoverage(event, scope, adminToken)
  if (
    !coverage.all &&
    !coverageAllowsUser(coverage, {
      branch: user.branch,
      zone: user.zone,
      area: user.area,
    })
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That user is outside the branches you cover',
      data: { code: 'out_of_scope' },
    })
  }
  const email = String(user.email ?? '')
    .trim()
    .toLowerCase()
  if (!email) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'Add an email address to this account before sending a password link',
    })
  }
  const personId = user.person || user.member_person || null
  let firstName = user.first_name ?? ''
  if (personId) {
    const person = await directusFetch<{
      data: { first_name: string | null } | null
    }>(event, `/items/people/${encodeURIComponent(personId)}`, {
      accessToken: adminToken,
      query: { fields: 'first_name' },
    }).catch(() => ({ data: null }))
    firstName = firstName || person.data?.first_name || ''
  }
  try {
    await sendAccountSetupLink(event, {
      personId,
      userId: user.id,
      email,
      firstName,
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
  return { data: { sent: true, email } }
})
