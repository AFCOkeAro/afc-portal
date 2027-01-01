import { toProperName, departmentGroupPatchSchema } from '@afc/shared'
import { syncDepartmentLeader } from '../../utils/department-leader'
import {
  isStandardDepartmentRole,
  normalizeCustomRoles,
} from '../../utils/department-roles'
import {
  departmentScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  positionalDepartmentAllows,
  requireCan,
  requirePositionalDepartmentModule,
  requireZoneInScope,
  resolveBranch,
  scopeZoneIds,
  throwValidation,
  updateItem,
} from '../../utils/portal'

/**
 * PATCH /api/departments/:id — edit a group or ministry (UX round 4).
 * Editable: name, code, description, status, category, leader and
 * placement (branch / zone / area, board Dec 2026). Branch placement
 * denormalises zone+area so the department rolls up into zone/area
 * lists; member junction rows are repointed to the new placement.
 * Failures carry { code, fields }, never a bare 500.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A department id is required' })
  }
  const rawBody = await readBody(event)
  const parsed = departmentGroupPatchSchema.safeParse(rawBody)
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (scope.positionalOnly) {
    const keys = rawBody && typeof rawBody === 'object' ? Object.keys(rawBody) : []
    if (
      !positionalDepartmentAllows(scope, id, 'purse') ||
      keys.some((key) => key !== 'funds_enabled')
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot edit this department/group',
        data: { code: 'positional_module_forbidden' },
      })
    }
  } else {
    requireCan(scope, 'departments', 'update')
  }
  requirePositionalDepartmentModule(scope, id)

  const row = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'departments',
    id,
    {
      fields: [
        'id',
        'branch',
        'zone',
        'area',
        'department_type',
        'leader_person',
        'custom_roles',
      ],
      scope: departmentScopeFilter(scope),
    },
  )
  const deptBranch = row.branch ? String(row.branch) : null
  const deptZone = row.zone ? String(row.zone) : null
  const deptArea = row.area ? String(row.area) : null

  // Placement resolution: branch wins and derives zone+area; explicit
  // null branch means area/zone-wide from the submitted zone/area.
  let nextBranch = deptBranch
  let nextZone = deptZone
  let nextArea = deptArea
  let placementChanged = false
  if (form.branch !== undefined || form.zone !== undefined || form.area !== undefined) {
    placementChanged = true
    if (form.branch) {
      const resolvedBranch = resolveBranch(scope, form.branch)
      if (!resolvedBranch) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your scope',
          data: {
            code: 'branch_out_of_scope',
            fields: { branch: 'Choose a branch you can see' },
          },
        })
      }
      nextBranch = resolvedBranch
      const branchRow = await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        'branches',
        nextBranch,
        { fields: ['id', 'zone', 'area'] },
      )
      nextZone = null
      nextArea = branchRow.area ? String(branchRow.area) : null
    } else if (form.branch === null) {
      nextBranch = null
      nextZone = form.zone !== undefined ? form.zone : deptZone
      if (nextZone) {
        await requireZoneInScope(scope, nextZone, await scopeZoneIds(event, scope))
        const zoneRow = await findScopedItem<Record<string, unknown>>(
          event,
          scope,
          'zones',
          nextZone,
          { fields: ['id', 'area'] },
        ).catch(() => null)
        nextArea = form.area ?? (zoneRow?.area ? String(zoneRow.area) : null)
      } else {
        nextArea = form.area ?? deptArea
      }
      if (nextArea && !scope.isArea && nextArea !== scope.areaId) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That area is outside your scope',
          data: {
            code: 'area_out_of_scope',
            fields: { area: 'Choose an area you can see' },
          },
        })
      }
    } else {
      // No branch change: zone/area edits only.
      if (form.zone !== undefined) nextZone = form.zone
      if (form.area !== undefined) nextArea = form.area
      if (nextZone && !nextBranch) {
        await requireZoneInScope(scope, nextZone, await scopeZoneIds(event, scope))
      }
    }
  }

  // Groups are branch-based (board Dec 2026): a group cannot sit area/zone
  // wide or be moved away from its branch.
  const resultingType = String(form.department_type ?? row.department_type ?? 'group')
  if (resultingType === 'group' && !nextBranch) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Groups are branch-based — choose a branch',
      data: {
        code: 'group_branch_required',
        fields: { branch: 'Choose the branch this group belongs to' },
      },
    })
  }

  // Parent link (0167): level-above department, rank + cycle checked
  // against the NEW placement computed above.
  let parentDepartment: string | null | undefined
  if (form.parent_department !== undefined) {
    parentDepartment = form.parent_department
    if (parentDepartment) {
      const parent = await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        'departments',
        parentDepartment,
        {
          fields: ['id', 'branch', 'zone', 'area', 'parent_department'],
          scope: departmentScopeFilter(scope),
        },
      ).catch(() => null)
      if (!parent) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That parent department is outside your scope',
          data: {
            code: 'parent_out_of_scope',
            fields: { parent_department: 'Choose a department you can see' },
          },
        })
      }
      const rankOf = (r: { branch?: unknown; zone?: unknown }) =>
        r.branch ? 0 : r.zone ? 1 : 2
      const childRank = nextBranch ? 0 : nextZone ? 1 : 2
      if (rankOf(parent) <= childRank) {
        throw createError({
          statusCode: 422,
          statusMessage:
            'The parent department must be at a higher level (zone above branch, area above zone)',
          data: {
            code: 'parent_level_invalid',
            fields: {
              parent_department: 'Pick a zone or area department above this one',
            },
          },
        })
      }
      // Cycle walk up the selected parent's chain.
      let cursor: Record<string, unknown> | null = parent
      for (let depth = 0; depth < 10 && cursor; depth++) {
        if (String(cursor.id) === id) {
          throw createError({
            statusCode: 422,
            statusMessage: 'That parent would create a circular department chain',
            data: {
              code: 'parent_cycle',
              fields: { parent_department: 'Circular parent chain' },
            },
          })
        }
        const nextId: string | null = cursor.parent_department
          ? String(cursor.parent_department)
          : null
        if (!nextId) break
        cursor = await findScopedItem<Record<string, unknown>>(
          event,
          scope,
          'departments',
          nextId,
          { fields: ['id', 'parent_department'], scope: departmentScopeFilter(scope) },
        ).catch(() => null)
      }
    }
  }

  let nextCustomRoles: string[] | undefined
  if (form.custom_roles !== undefined) {
    const next = normalizeCustomRoles(form.custom_roles)
    const reserved = next.find((role) => isStandardDepartmentRole(role))
    if (reserved) {
      throw createError({
        statusCode: 422,
        statusMessage: `${reserved} is already a standard department role`,
        data: {
          code: 'reserved_role',
          fields: { custom_roles: 'Standard roles are always available' },
        },
      })
    }
    const removed = normalizeCustomRoles(row.custom_roles).filter(
      (role) => !next.some((entry) => entry.toLowerCase() === role.toLowerCase()),
    )
    if (removed.length > 0) {
      const links = await listItems<{ role: string | null }>(
        event,
        scope,
        'people_departments',
        {
          filter: {
            _and: [{ departments: { _eq: id } }, { status: { _eq: 'active' } }],
          },
          fields: ['role'],
          limit: -1,
        },
      ).catch(() => ({ data: [] as Array<{ role: string | null }> }))
      const held = new Set(
        links.data.map((link) => String(link.role ?? '').toLowerCase()).filter(Boolean),
      )
      const blocked = removed.filter((role) => held.has(role.toLowerCase()))
      if (blocked.length > 0) {
        throw createError({
          statusCode: 422,
          statusMessage: `Cannot remove a role still held by an active member: ${blocked.join(', ')}`,
          data: {
            code: 'role_in_use',
            fields: {
              custom_roles: 'Unassign that role from members before removing it',
            },
          },
        })
      }
    }
    nextCustomRoles = next
  }

  const patch: Record<string, unknown> = {}
  if (nextCustomRoles !== undefined) patch.custom_roles = nextCustomRoles
  if (parentDepartment !== undefined) patch.parent_department = parentDepartment
  if (form.name !== undefined) patch.name = toProperName(form.name)
  if (form.department_type !== undefined) patch.department_type = form.department_type
  if (form.code !== undefined) patch.code = form.code
  if (form.description !== undefined) patch.description = form.description
  if (form.status !== undefined) patch.status = form.status
  if (form.funds_enabled !== undefined) patch.funds_enabled = form.funds_enabled
  if (form.leader_person !== undefined) {
    patch.leader_person = form.leader_person
    if (form.leader_person === null) patch.leader_acting = false
  }
  if (form.leader_acting !== undefined) {
    const hasLeader = (form.leader_person ?? row.leader_person ?? null) !== null
    patch.leader_acting = hasLeader ? form.leader_acting : false
  }
  if (placementChanged) {
    patch.branch = nextBranch
    patch.zone = nextZone
    patch.area = nextArea
  }

  const updated =
    Object.keys(patch).length > 0
      ? await updateItem<Record<string, unknown>>(event, scope, 'departments', id, patch)
      : row

  if (form.leader_person !== undefined) {
    let leaderBranch = deptBranch
    if (form.leader_person) {
      const leaderPerson = await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        'people',
        form.leader_person,
        { fields: ['id', 'branch'] },
      )
      leaderBranch =
        deptBranch ?? (leaderPerson.branch ? String(leaderPerson.branch) : null)
    }
    await syncDepartmentLeader(event, scope, id, form.leader_person, {
      branch: leaderBranch,
      zone: deptZone,
    })
  }

  if (placementChanged) {
    // Repoint active member junctions to the new placement: branch rows
    // take the department branch; area-wide rows keep each member's own
    // branch (filled from their people row when missing).
    const junctions = await listItems<Record<string, unknown>>(
      event,
      scope,
      'people_departments',
      {
        filter: {
          _and: [{ departments: { _eq: id } }, { status: { _eq: 'active' } }],
        },
        fields: ['id', 'people', 'branch', 'zone'],
        limit: -1,
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    const personIds = [
      ...new Set(
        junctions.data
          .map((j) => j.people)
          .filter((v): v is string => typeof v === 'string' && v.length > 0),
      ),
    ]
    const personBranch = new Map<string, string | null>()
    if (!nextBranch && personIds.length > 0) {
      const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
        filter: { id: { _in: personIds } },
        fields: ['id', 'branch'],
        limit: personIds.length,
      }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
      for (const person of people.data) {
        personBranch.set(String(person.id), person.branch ? String(person.branch) : null)
      }
    }
    for (const junction of junctions.data) {
      const targetBranch =
        nextBranch ??
        personBranch.get(String(junction.people)) ??
        (junction.branch ? String(junction.branch) : null)
      const targetZone = nextZone ?? (junction.zone ? String(junction.zone) : null)
      if (
        String(junction.branch ?? '') !== String(targetBranch ?? '') ||
        String(junction.zone ?? '') !== String(targetZone ?? '')
      ) {
        await updateItem(event, scope, 'people_departments', String(junction.id), {
          branch: targetBranch,
          zone: targetZone,
        })
      }
    }
  }

  return {
    data: { ...updated, id: String((updated as Record<string, unknown>).id ?? id) },
  }
})
