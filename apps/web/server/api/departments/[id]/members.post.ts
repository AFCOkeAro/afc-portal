import { departmentMemberLinkSchema } from '@afc/shared'
import { syncDepartmentLeader } from '../../../utils/department-leader'
import { resolveDepartmentMemberRole } from '../../../utils/department-roles'
import { directusAdminToken } from '../../../utils/directus-admin'
import { loadCustomPositionRoles } from '../../../utils/position-modules'
import {
  createItem,
  departmentScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * POST /api/departments/:id/members — link a person into the department.
 *
 * Writes the `people_departments` junction (data-model §2.4), so the
 * junction's create grant governs. Unlink deactivates instead of deleting, so
 * re-linking reactivates the same row rather than colliding with the unique
 * (people, departments) pair.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people_departments', 'create')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A department id is required' })
  }
  requirePositionalDepartmentModule(scope, id, 'members')
  // AFC-566: scope-gate and junction reads/writes below hit 0020
  // collections. Map an unreadable store to the named error, never a bare
  // 500; deliberate 4xx (scope 404s, validation) pass through untouched.
  let existing: { data: Record<string, unknown>[] }
  let personId: string
  let role: string | null
  let linkBranch: string | null = null
  let linkZone: string | null = null
  try {
    const department = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'departments',
      id,
      {
        fields: ['id', 'branch', 'zone', 'department_type', 'custom_roles'],
        scope: departmentScopeFilter(scope),
      },
    )
    linkBranch = department.branch ? String(department.branch) : null
    linkZone = department.zone ? String(department.zone) : null

    const parsed = departmentMemberLinkSchema.safeParse(await readBody(event))
    if (!parsed.success) throwValidation(parsed.error)
    personId = parsed.data.person
    const roleKind =
      String(department.department_type ?? '') === 'group' ? 'group' : 'department'
    const roleToken = await directusAdminToken(event).catch(() => scope.token)
    const positionRoles = await loadCustomPositionRoles(event, roleToken, roleKind)
    role = resolveDepartmentMemberRole(
      parsed.data.role,
      department.custom_roles,
      positionRoles[roleKind].map((entry) => entry.key),
    )

    const personRow = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      personId,
      { fields: ['id', 'branch'] },
    )
    if (!linkBranch && personRow.branch) linkBranch = String(personRow.branch)
    if (!linkZone && linkBranch) {
      // Rollup: area-wide departments stamp the member's own zone too.
      const branchRows = await listItems<{ zone: string | null }>(
        event,
        scope,
        'branches',
        {
          filter: { id: { _eq: linkBranch } },
          fields: ['zone'],
          limit: 1,
        },
      ).catch(() => ({ data: [] as Array<{ zone: string | null }> }))
      linkZone = branchRows.data[0]?.zone ? String(branchRows.data[0].zone) : null
    }

    existing = await listItems<Record<string, unknown>>(
      event,
      scope,
      'people_departments',
      {
        filter: {
          _and: [{ departments: { _eq: id } }, { people: { _eq: personId } }],
        },
        fields: ['id', 'status', 'role'],
        limit: 1,
      },
    )
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_store', '0020')
  }
  const row = existing.data[0]
  if (row && row.status === 'active') {
    // Role change on an active member (e.g. promote to leader) must take
    // effect — previously this returned the old role unchanged, so a
    // newly linked leader never appeared as leader anywhere.
    if (String(row.role ?? '') !== String(role ?? '')) {
      await updateItem(event, scope, 'people_departments', String(row.id), { role })
    }
    if (role === 'leader') {
      await syncDepartmentLeader(event, scope, id, personId, {
        branch: linkBranch,
        zone: linkZone,
      })
    } else {
      const dept = await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        'departments',
        id,
        { fields: ['id', 'leader_person'] },
      ).catch(() => null)
      if (dept && String(dept.leader_person ?? '') === personId) {
        await syncDepartmentLeader(event, scope, id, null, {
          branch: linkBranch,
          zone: linkZone,
        })
      }
    }
    return {
      data: {
        id: String(row.id),
        departments: id,
        person: personId,
        role,
        reactivated: false,
      },
    }
  }
  // Junction writes hit the same 0020 store: same named error, same 4xx
  // passthrough (validation already returned above; update/create 404s
  // from Directus stay 404s).
  try {
    if (row) {
      const reactivated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'people_departments',
        String(row.id),
        { status: 'active', role },
      )
      if (role === 'leader') {
        await syncDepartmentLeader(event, scope, id, personId, {
          branch: linkBranch,
          zone: linkZone,
        })
      }
      return {
        data: {
          id: String(reactivated.id),
          departments: id,
          person: personId,
          role,
          reactivated: true,
        },
      }
    }

    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'people_departments',
      {
        departments: id,
        people: personId,
        role,
        joined_at: new Date().toISOString().slice(0, 10),
        status: 'active',
        // Denormalised placement: differentiates branch/zone leaders on
        // the same department row (board Dec 2026).
        branch: linkBranch,
        zone: linkZone,
      },
    )
    if (role === 'leader') {
      await syncDepartmentLeader(event, scope, id, personId, {
        branch: linkBranch,
        zone: linkZone,
      })
    }
    return {
      data: {
        id: String(created.id),
        departments: id,
        person: personId,
        role,
        reactivated: false,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_store', '0020')
  }
})
