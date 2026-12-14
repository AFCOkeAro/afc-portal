import { departmentGroupPatchSchema } from '@afc/shared'
import { syncDepartmentLeader } from '../../utils/department-leader'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../utils/portal'

/**
 * PATCH /api/departments/:id — edit a group or ministry (UX round 4).
 * Editable: name, code, description, status, category and leader. A
 * leader change syncs column + junction via syncDepartmentLeader.
 * Scope placement (branch / zone / area) never moves here. Failures
 * carry { code, fields }, never a bare 500.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'update')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A department id is required' })
  }
  const parsed = departmentGroupPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const row = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'departments',
    id,
    {
      fields: ['id', 'branch', 'zone'],
    },
  )
  const deptBranch = row.branch ? String(row.branch) : null
  const deptZone = row.zone ? String(row.zone) : null

  const patch: Record<string, unknown> = {}
  if (form.name !== undefined) patch.name = form.name
  if (form.department_type !== undefined) patch.department_type = form.department_type
  if (form.code !== undefined) patch.code = form.code
  if (form.description !== undefined) patch.description = form.description
  if (form.status !== undefined) patch.status = form.status
  if (form.leader_person !== undefined) patch.leader_person = form.leader_person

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

  return {
    data: { ...updated, id: String((updated as Record<string, unknown>).id ?? id) },
  }
})
