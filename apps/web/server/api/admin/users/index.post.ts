import { STAFF_ROLES, primaryStaffRole } from '@afc/shared'
import { requireAccessViewer, requireSuperAdmin } from '../../../utils/admin-guard'
import {
  coverageAllowsAssignment,
  loadAccessCoverage,
} from '../../../utils/access-coverage'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import { sendAccountSetupLink } from '../../../utils/account-setup-link'
import { isPublicServiceRole } from '../../../utils/custom-grants'

/**
 * POST /api/admin/users — add a person with a permission level and coverage
 * (AFC-914). Area admins only, mirroring PATCH /api/admin/users/:id, except
 * assigning `super_admin` (AFC-1077): that maps to the Directus Administrator
 * system role and requires a super admin.
 *
 * Body: email + name (identity), staff_role (permission level), and coverage
 * (area / zone / branch / AVS location / BSC). Modules need no coverage
 * value: they are derived from the staff role by the role matrix, and the
 * UI previews them read-only. AVS/BSC coverage resolves to the parent
 * branch scope — both collections hang off a branch — so no new register
 * or store is introduced here.
 *
 * Flow: Directus invite (POST /users/invite) then PATCH the invited row
 * with staff_role + scope links. Invite sends the set-password email; this
 * route never accepts, generates, or returns a password. A duplicate email
 * is a 409 naming the existing row instead of a silent update.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Directus No Access role every member login carries. */
const MEMBER_NO_ACCESS_ROLE = 'b9f6ca03-313f-533d-9315-851744a4b21d'

const BUILT_IN_ROLE_NAMES: Record<string, string> = {
  super_admin: 'Administrator',
  area_admin: 'Area Admin',
  zone_admin: 'Zone Admin',
  branch_admin: 'Branch Admin',
  registration_assistant: 'Registration Assistant',
  registration_desk: 'Registration Desk',
  department_leader: 'Department Leader',
  volunteer: 'Volunteer',
  none: 'No Access',
}

function asUuid(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  return UUID_PATTERN.test(value.trim()) ? value.trim() : null
}

function asText(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  return value.trim().slice(0, max)
}

function invalid(message: string, fields: Record<string, string>): never {
  throw createError({
    statusCode: 400,
    statusMessage: message,
    data: { code: 'validation_error', fields },
  })
}

async function roleIdByName(
  event: Parameters<typeof directusFetch>[0],
  token: string,
  name: string,
): Promise<string | null> {
  const match = await directusFetch<{ data: Array<{ id: string }> }>(event, '/roles', {
    accessToken: token,
    query: { filter: { name: { _eq: name } }, fields: 'id', limit: 1 },
  })
  return (match.data ?? [])[0]?.id ?? null
}

export default defineEventHandler(async (event) => {
  const scope = await requireAccessViewer(event)
  const actor = scope.session.user
  const adminToken = await directusAdminToken(event)
  const coverage = await loadAccessCoverage(event, scope, adminToken)
  const body = await readBody<Record<string, unknown>>(event)

  const personId = asUuid(body?.person_id)
  if (!personId) {
    invalid('Choose an existing person profile', { person_id: 'Required' })
  }

  const requestedRoles = Array.isArray(body?.staff_roles)
    ? body.staff_roles
        .map((value) => asText(value, 60))
        .filter((value): value is string => Boolean(value))
    : []
  const roleInput =
    requestedRoles.length > 0
      ? requestedRoles
      : [asText(body?.staff_role, 60)].filter((value): value is string => Boolean(value))
  if (roleInput.length === 0) {
    invalid('A staff role is required', { staff_role: 'Required' })
  }
  const staffRoles = [...new Set(roleInput)]
  if (staffRoles.some((roleKey) => isPublicServiceRole(roleKey))) {
    invalid('Public portal service roles cannot be assigned to people', {
      staff_role: 'Not allowed',
    })
  }
  const staffRole = String(primaryStaffRole(staffRoles))
  // AFC-1077: promoting to super_admin is a one-way door — it maps to the
  // Directus Administrator system role, which bypasses every Directus
  // policy. Only a super admin may assign it (either spelling the selects
  // submit); area admins keep every other assignment.
  if (staffRole === 'super_admin' || staffRole === 'Administrator') {
    await requireSuperAdmin(event)
  }
  // AFC-1427 (mirrors PATCH /api/admin/users/:id): minting an area_admin is
  // creating a peer of the actor — behind the same one-way door.
  if (staffRole === 'area_admin' && actor.staffRole !== 'super_admin') {
    invalid('Area admins are minted by a super admin', { staff_role: 'Not allowed' })
  }
  if (
    actor.staffRole === 'zone_admin' &&
    ['super_admin', 'Administrator', 'area_admin', 'zone_admin'].includes(staffRole)
  ) {
    invalid('Zone admins can only assign branch-level roles', {
      staff_role: 'Not allowed',
    })
  }
  let roleId: string | null = null
  for (const roleKey of staffRoles) {
    const builtInRole = (STAFF_ROLES as readonly string[]).includes(roleKey)
    const roleName = builtInRole ? (BUILT_IN_ROLE_NAMES[roleKey] ?? null) : roleKey
    if (!roleName) {
      invalid(`No Directus role for “${roleKey}”`, { staff_role: 'Unknown role' })
    }
    const foundRoleId = await roleIdByName(event, adminToken, roleName)
    if (!foundRoleId) {
      invalid(
        builtInRole
          ? `Seeded Directus role “${roleName}” is missing`
          : `No Directus role named “${roleKey}” — create it on the Roles tab first`,
        { staff_role: 'Unknown role' },
      )
    }
    if (roleKey === staffRole) roleId = foundRoleId
  }
  if (!roleId) roleId = await roleIdByName(event, adminToken, staffRole)

  // Existing profile only: read the people row with the admin token.
  interface PersonProfile {
    id: string
    first_name: string | null
    last_name: string | null
    email: string | null
    branch: string | null
    status: string | null
  }
  const personRes = await directusFetch<{ data: PersonProfile | null }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: adminToken,
      query: { fields: 'id,first_name,last_name,email,branch,status' },
    },
  ).catch(() => ({ data: null }))
  const person = personRes.data
  if (!person) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That person profile was not found',
      data: { code: 'person_not_found' },
    })
  }
  if (!coverage.all && !coverageAllowsAssignment(coverage, { branch: person.branch })) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That person is outside the branches you cover',
      data: { code: 'out_of_scope' },
    })
  }
  const email = asText(person.email, 254)?.toLowerCase() ?? null
  if (!email || !EMAIL_PATTERN.test(email)) {
    invalid('Add an email address to this person profile before granting access', {
      person_id: 'Email required on the profile',
    })
  }
  const firstName = asText(person.first_name, 100)
  const lastName = asText(person.last_name, 100)

  interface ExistingLogin {
    id: string
    email: string | null
    role: string | null
    staff_role: string | null
    person: string | null
    member_person: string | null
  }
  const existing = await directusFetch<{ data: ExistingLogin[] }>(event, '/users', {
    accessToken: adminToken,
    query: {
      filter: {
        _or: [
          { email: { _eq: email } },
          { person: { _eq: personId } },
          { member_person: { _eq: personId } },
        ],
      },
      fields: 'id,email,role,staff_role,person,member_person',
      limit: 5,
    },
  })
  const login = (existing.data ?? [])[0] ?? null
  if (login) {
    const linkedPerson = login.person ?? login.member_person ?? null
    const isMemberLogin =
      String(login.staff_role ?? 'none') === 'none' &&
      String(login.role ?? '') === MEMBER_NO_ACCESS_ROLE
    if (!isMemberLogin || (linkedPerson && linkedPerson !== personId)) {
      throw createError({
        statusCode: 409,
        statusMessage:
          'This profile already has a portal login with access — use Edit on their row instead',
        data: { code: 'already_exists', fields: { person_id: 'Login already exists' } },
      })
    }
  }

  // Coverage: explicit branch/zone/area UUIDs, plus AVS/BSC pickers that
  // resolve to their parent branch. Every candidate branch must agree.
  const branchCandidates: string[] = []
  const explicitBranch = asUuid(body?.branch)
  if (explicitBranch) branchCandidates.push(explicitBranch)

  const avsLocation = asUuid(body?.avs_location)
  if (avsLocation) {
    const row = await directusFetch<{ data: { branch: string | null } }>(
      event,
      `/items/outreach_locations/${avsLocation}`,
      { accessToken: adminToken, query: { fields: 'branch' } },
    )
    if (!row.data?.branch) {
      invalid('That AVS location has no branch link', { avs_location: 'No branch' })
    }
    branchCandidates.push(row.data.branch)
  }

  const bsc = asUuid(body?.bsc)
  if (bsc) {
    const row = await directusFetch<{
      data: { parent_branch: string | null; zone: string | null }
    }>(event, `/items/bscs/${bsc}`, {
      accessToken: adminToken,
      query: { fields: 'parent_branch,zone' },
    })
    if (!row.data?.parent_branch) {
      invalid('That BSC has no parent branch', { bsc: 'No branch' })
    }
    branchCandidates.push(row.data.parent_branch)
  }

  const uniqueBranches = [...new Set(branchCandidates)]
  if (uniqueBranches.length > 1) {
    invalid('Coverage branches disagree — pick one branch', { branch: 'Conflict' })
  }
  const zone = asUuid(body?.zone)
  let area = asUuid(body?.area)
  const requestedBranch = uniqueBranches[0] ?? null
  // Zone-only coverage stays zone-only (do not auto-fill the person's home
  // branch); branch-only coverage stays branch-only (do not derive zone_ids
  // from the branch, which would widen it to the whole zone).
  const branch = requestedBranch ?? (zone ? null : (person.branch ?? null))
  if (branch) {
    const row = await directusFetch<{
      data: { zone: string | null; area: string | null }
    }>(event, `/items/branches/${branch}`, {
      accessToken: adminToken,
      query: { fields: 'zone,area' },
    })
    if (zone && row.data?.zone && String(row.data.zone) !== zone) {
      invalid('That branch is not in the selected zone', {
        branch: 'Branch is not in the selected zone',
      })
    }
    area = area ?? row.data?.area ?? null
  } else if (zone && !area) {
    const row = await directusFetch<{ data: { area: string | null } }>(
      event,
      `/items/zones/${zone}`,
      { accessToken: adminToken, query: { fields: 'area' } },
    )
    area = row.data?.area ?? null
  }

  // AFC-1427: scope containment, extended (Dec 2026) for zone admins. The
  // coverage resolution above derives area from the branch/zone, so the
  // resolved links are what get checked here; the pickers that feed this
  // route are already scoped and this is the backstop.
  if (actor.staffRole !== 'super_admin') {
    if (actor.staffRole === 'area_admin' && !scope.areaId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your account has no area link, so it cannot assign user scope',
        data: { code: 'out_of_scope' },
      })
    }
    if (branch) {
      const branchRow = await directusFetch<{
        data: { zone: string | null; area: string | null } | null
      }>(event, `/items/branches/${branch}`, {
        accessToken: adminToken,
        query: { fields: 'zone,area' },
      }).catch(() => null)
      if (!branchRow?.data) {
        invalid('Unknown branch', { branch: 'Unknown branch' })
      }
      if (
        actor.staffRole === 'area_admin' &&
        branchRow.data?.area &&
        branchRow.data.area !== scope.areaId
      ) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your area',
          data: { code: 'out_of_scope' },
        })
      }
    }
    if (zone) {
      const zoneRow = await directusFetch<{
        data: { area: string | null } | null
      }>(event, `/items/zones/${zone}`, {
        accessToken: adminToken,
        query: { fields: 'area' },
      }).catch(() => null)
      if (!zoneRow?.data) {
        invalid('Unknown zone', { zone: 'Unknown zone' })
      }
      if (
        actor.staffRole === 'area_admin' &&
        zoneRow.data?.area &&
        zoneRow.data.area !== scope.areaId
      ) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That zone is outside your area',
          data: { code: 'out_of_scope' },
        })
      }
    }
    if (area && actor.staffRole === 'area_admin' && area !== scope.areaId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'You can only create users inside your own area',
        data: { code: 'out_of_scope' },
      })
    }
    if (actor.staffRole === 'zone_admin' && !branch && !zone) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Choose a branch inside your zone',
        data: { code: 'out_of_scope' },
      })
    }
    if (!coverageAllowsAssignment(coverage, { branch, zone, area })) {
      throw createError({
        statusCode: 403,
        statusMessage:
          actor.staffRole === 'zone_admin'
            ? 'You can only create users inside branches you cover'
            : 'You can only create users inside your own area',
        data: { code: 'out_of_scope' },
      })
    }
  }

  let id: string
  let setupEmailSent: boolean | null
  if (login) {
    // Existing No-Access member login linked to this profile: upgrade it in
    // place instead of creating a duplicate login.
    await directusFetch(event, `/users/${login.id}`, {
      accessToken: adminToken,
      method: 'PATCH',
      body: {
        first_name: firstName,
        last_name: lastName,
        staff_role: staffRole,
        staff_roles: staffRoles,
        role: roleId,
        person: personId,
        branch,
        branch_ids: branch ? [branch] : [],
        zone,
        zone_ids: zone ? [zone] : [],
        area,
      },
    })
    id = login.id
    try {
      await sendAccountSetupLink(event, {
        personId,
        userId: id,
        email,
        firstName: firstName ?? '',
        adminToken,
      })
      setupEmailSent = true
    } catch {
      setupEmailSent = false
    }
  } else {
    // Directus /users/invite rejects the seeded roles (Joi requires UUIDv4,
    // seeded role ids are UUIDv5). Create the login directly without a
    // password, then send our own portal set-password link (purpose=staff).
    const createdUser = await directusFetch<{ data: { id: string } }>(event, '/users', {
      accessToken: adminToken,
      method: 'POST',
      body: {
        email,
        first_name: firstName,
        last_name: lastName,
        staff_role: staffRole,
        staff_roles: staffRoles,
        role: roleId,
        status: 'active',
        person: personId,
        branch,
        branch_ids: branch ? [branch] : [],
        zone,
        zone_ids: zone ? [zone] : [],
        area,
        email_notifications: true,
      },
    })
    id = String(createdUser.data.id)
    try {
      await sendAccountSetupLink(event, {
        personId,
        userId: id,
        email,
        firstName: firstName ?? '',
        adminToken,
      })
      setupEmailSent = true
    } catch {
      setupEmailSent = false
    }
  }
  return {
    data: {
      id,
      email,
      person_id: personId,
      staff_role: staffRole,
      staff_roles: staffRoles,
      upgraded: Boolean(login),
      setup_email_sent: setupEmailSent,
    },
  }
})
