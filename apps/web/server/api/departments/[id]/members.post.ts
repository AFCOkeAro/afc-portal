import { departmentMemberLinkSchema } from '@afc/shared'
import { ensureDepartmentMember } from '../../../utils/department-member'
import { resolveDepartmentMemberRole } from '../../../utils/department-roles'
import { directusAdminToken } from '../../../utils/directus-admin'
import { assertPositionalMemberChange } from '../../../utils/positional-member-policy'
import { loadCustomPositionRoles } from '../../../utils/position-modules'
import {
  departmentScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'

/**
 * POST /api/departments/:id/members — link a person into the department.
 *
 * Writes/updates the `people_departments` junction (data-model §2.4). Unlink
 * deactivates rather than deletes, so re-linking or toggling a former member
 * back active reuses the same row. Area-level departments may also place the
 * member into a named lower-level (branch/zone) department in the same call.
 *
 * Pastors belong to one department at area level (one per branch): linking a
 * branch pastor into another area-level department as an ordinary member is
 * refused, and the area Pastor unit holds one member per branch.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people_departments', 'create')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A department id is required' })
  }
  requirePositionalDepartmentModule(scope, id, 'members')

  let personId: string
  let role: string | null
  let linkBranch: string | null
  let linkZone: string | null
  let lowerDepartmentId: string | null = null
  let lowerBranch: string | null = null
  let lowerZone: string | null = null

  try {
    const department = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'departments',
      id,
      {
        fields: [
          'id',
          'name',
          'code',
          'branch',
          'zone',
          'area',
          'department_type',
          'custom_roles',
        ],
        scope: departmentScopeFilter(scope),
      },
    )
    linkBranch = department.branch ? String(department.branch) : null
    linkZone = department.zone ? String(department.zone) : null
    const isAreaLevel = !department.branch && !department.zone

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
    await assertPositionalMemberChange(event, scope, id, personId, role)

    const personRow = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      personId,
      { fields: ['id', 'branch', 'worker_roles'] },
    )
    if (!linkBranch && personRow.branch) linkBranch = String(personRow.branch)
    if (!linkZone && linkBranch) {
      const branchRows = await listItems<{ zone: string | null }>(
        event,
        scope,
        'branches',
        { filter: { id: { _eq: linkBranch } }, fields: ['zone'], limit: 1 },
      ).catch(() => ({ data: [] as Array<{ zone: string | null }> }))
      linkZone = branchRows.data[0]?.zone ? String(branchRows.data[0].zone) : null
    }

    // Lower-level department placement (area -> branch/zone child).
    if (parsed.data.lower_department) {
      if (!isAreaLevel) {
        throw createError({
          statusCode: 400,
          statusMessage:
            'Lower-level placement is only valid on an area-level department',
          data: { code: 'lower_department_not_area_level' },
        })
      }
      const lower = await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        'departments',
        parsed.data.lower_department,
        {
          fields: ['id', 'branch', 'zone', 'parent_department'],
          scope: departmentScopeFilter(scope),
        },
      ).catch(() => null)
      if (!lower || String(lower.parent_department ?? '') !== id) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Choose a lower-level department under this one',
          data: {
            code: 'lower_department_invalid',
            fields: { lower_department: 'Choose a child department' },
          },
        })
      }
      lowerDepartmentId = String(lower.id)
      lowerBranch = lower.branch ? String(lower.branch) : null
      lowerZone = lower.zone ? String(lower.zone) : null
    }

    // Pastors: one area-level department; one area Pastor per branch.
    if (isAreaLevel) {
      const code = String(department.code ?? '').toUpperCase()
      const workerRoles = Array.isArray(personRow.worker_roles)
        ? (personRow.worker_roles as unknown[]).map((entry) => String(entry))
        : []
      let branchPastor = false
      if (personRow.branch) {
        const branchRow = await listItems<{ pastor: string | null }>(
          event,
          scope,
          'branches',
          {
            filter: { id: { _eq: String(personRow.branch) } },
            fields: ['pastor'],
            limit: 1,
          },
        ).catch(() => ({ data: [] as Array<{ pastor: string | null }> }))
        branchPastor = String(branchRow.data[0]?.pastor ?? '') === personId
      }
      const isPastor =
        branchPastor || workerRoles.some((entry) => /^pastor(\s|$|\()/i.test(entry))
      if (isPastor) {
        if (code.startsWith('PASTORS')) {
          const sameBranch = await listItems<Record<string, unknown>>(
            event,
            scope,
            'people_departments',
            {
              filter: {
                _and: [
                  { departments: { _eq: id } },
                  { status: { _eq: 'active' } },
                  { people: { _neq: personId } },
                ],
              },
              fields: ['id', 'people'],
              limit: -1,
            },
          ).catch(() => ({ data: [] as Record<string, unknown>[] }))
          const peers = (sameBranch.data ?? []).filter(
            (row) => String(row.id ?? '').length > 0,
          )
          if (personRow.branch && peers.length > 0) {
            const peerIds = peers.map((row) => String(row.people ?? '')).filter(Boolean)
            const peerPeople = await listItems<{ id: string; branch: string | null }>(
              event,
              scope,
              'people',
              {
                filter: { id: { _in: peerIds } },
                fields: ['id', 'branch'],
                limit: peerIds.length,
              },
            ).catch(() => ({ data: [] as Array<{ id: string; branch: string | null }> }))
            if (
              peerPeople.data.some(
                (peer) => String(peer.branch ?? '') === String(personRow.branch ?? ''),
              )
            ) {
              throw createError({
                statusCode: 409,
                statusMessage:
                  'That branch already has one Pastor in the area Pastor unit',
                data: { code: 'pastor_one_per_branch' },
              })
            }
          }
        } else if (role !== 'leader') {
          const others = await listItems<Record<string, unknown>>(
            event,
            scope,
            'people_departments',
            {
              filter: {
                _and: [
                  { people: { _eq: personId } },
                  { status: { _eq: 'active' } },
                  { departments: { _neq: id } },
                  {
                    departments: {
                      branch: { _null: true },
                      zone: { _null: true },
                      code: { _nlike: 'PASTORS%' },
                    },
                  },
                ],
              },
              fields: ['id', 'departments'],
              limit: 1,
            },
          ).catch(() => ({ data: [] as Record<string, unknown>[] }))
          if ((others.data ?? []).length > 0) {
            throw createError({
              statusCode: 409,
              statusMessage: 'A pastor can belong to only one department at area level',
              data: { code: 'pastor_one_area_department' },
            })
          }
        }
      }
    }

    const linked = await ensureDepartmentMember(event, scope, {
      departmentId: id,
      personId,
      role,
      branch: linkBranch,
      zone: linkZone,
    })

    if (lowerDepartmentId) {
      await ensureDepartmentMember(event, scope, {
        departmentId: lowerDepartmentId,
        personId,
        role: role === 'leader' ? 'leader' : 'member',
        branch: lowerBranch,
        zone: lowerZone,
      })
    }

    return {
      data: {
        id: linked.id,
        departments: id,
        person: personId,
        role,
        reactivated: linked.reactivated,
        ...(lowerDepartmentId ? { lower_department: lowerDepartmentId } : {}),
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_store', '0020')
  }
})
