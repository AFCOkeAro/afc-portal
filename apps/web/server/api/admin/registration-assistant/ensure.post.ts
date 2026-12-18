import { requireArea } from '../../../utils/admin-guard'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'

/**
 * POST /api/admin/registration-assistant/ensure — one-click setup for the
 * dedicated Registration Assistant role (AFC-1313 / AFC-1298).
 *
 * The role is a built-in staff role in code (`registration_assistant`) whose
 * Directus display name is "Registration Assistant". Creating the Directus
 * role, its policy, the access link and the minimum permission rows by hand is
 * the step that made assistants fall back to Area Admin. This endpoint does it
 * from the admin Roles page, idempotently:
 *
 *   events: read                    (the area-wide YSTC26 event)
 *   branches: read                  (branch labels in the register modal)
 *   people: read                    (branch member lookup)
 *   event_registrations: create,
 *                        read,
 *                        update     (register + check-in; no delete)
 *   directus_users: read            (own row only — session bootstrap)
 *
 * No finance, no exports, no area-wide people read beyond the matrix's
 * own-branch scope. The portal's custom-grant loader treats a built-in role
 * through the code matrix; the Directus rows are the second layer. Nothing
 * here creates a user account.
 */
const ROLE_NAME = 'Registration Assistant'

const USER_FIELDS = [
  'id',
  'email',
  'first_name',
  'last_name',
  'staff_role',
  'status',
  'role',
  'branch',
  'branch_ids',
  'department_ids',
  'person',
  'member_person',
  'area',
  'zone',
  'zone_ids',
]

const GRANTS: Array<{
  collection: string
  action: string
  fields: string[]
  permissions?: Record<string, unknown>
}> = [
  {
    collection: 'directus_users',
    action: 'read',
    fields: USER_FIELDS,
    permissions: { id: { _eq: '$CURRENT_USER.id' } },
  },
  { collection: 'events', action: 'read', fields: ['*'] },
  { collection: 'branches', action: 'read', fields: ['*'] },
  { collection: 'people', action: 'read', fields: ['*'] },
  { collection: 'event_registrations', action: 'create', fields: ['*'] },
  { collection: 'event_registrations', action: 'read', fields: ['*'] },
  { collection: 'event_registrations', action: 'update', fields: ['*'] },
]

export default defineEventHandler(async (event) => {
  await requireArea(event)
  const adminToken = await directusAdminToken(event)

  let created = false
  const found = await directusFetch<{
    data: Array<{ id: string; name: string }>
  }>(event, '/roles', {
    accessToken: adminToken,
    query: {
      filter: { name: { _eq: ROLE_NAME } },
      fields: 'id,name',
      limit: 1,
    },
  })
  let roleId = found.data?.[0]?.id ?? ''
  if (roleId === '') {
    const role = await directusFetch<{ data: { id: string } }>(event, '/roles', {
      accessToken: adminToken,
      method: 'POST',
      body: {
        name: ROLE_NAME,
        description:
          'Branch registration desk: register people and check tickets for the own branch only.',
        icon: 'how_to_reg',
      },
    })
    roleId = role.data.id
    created = true
  }

  const policies = await directusFetch<{
    data: Array<{ policy: string | null }>
  }>(event, '/access', {
    accessToken: adminToken,
    query: { filter: { role: { _eq: roleId } }, fields: 'policy', limit: -1 },
  })
  let policyId =
    (policies.data ?? [])
      .map((row) => row.policy)
      .find((policy): policy is string => typeof policy === 'string' && policy !== '') ??
    ''
  if (policyId === '') {
    const policy = await directusFetch<{ data: { id: string } }>(event, '/policies', {
      accessToken: adminToken,
      method: 'POST',
      body: {
        name: `${ROLE_NAME} policy`,
        description: 'Least-privilege registration desk policy (AFC-1313).',
        app_access: true,
        admin_access: false,
      },
    })
    policyId = policy.data.id
    await directusFetch(event, '/access', {
      accessToken: adminToken,
      method: 'POST',
      body: { role: roleId, policy: policyId },
    })
  }

  const granted: string[] = []
  for (const grant of GRANTS) {
    const existing = await directusFetch<{ data: Array<{ id: number }> }>(
      event,
      '/permissions',
      {
        accessToken: adminToken,
        query: {
          filter: {
            policy: { _eq: policyId },
            collection: { _eq: grant.collection },
            action: { _eq: grant.action },
          },
          fields: 'id',
          limit: 1,
        },
      },
    )
    if ((existing.data ?? []).length > 0) continue
    await directusFetch(event, '/permissions', {
      accessToken: adminToken,
      method: 'POST',
      body: {
        policy: policyId,
        collection: grant.collection,
        action: grant.action,
        fields: grant.fields,
        ...(grant.permissions === undefined ? {} : { permissions: grant.permissions }),
      },
    })
    granted.push(`${grant.collection}:${grant.action}`)
  }

  return {
    data: {
      roleId,
      policyId,
      created,
      granted,
      name: ROLE_NAME,
      staffRole: 'registration_assistant',
    },
  }
})
