import { departmentGroupPatchSchema } from '@afc/shared'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
  updateItem,
} from '../../utils/portal'

/**
 * PATCH /api/departments/:id — edit a group or ministry (UX round 4).
 * Editable: name, code, description, status, and leader. A leader change
 * demotes the previous active leaders to member and links the new leader
 * (reactivating their row when one exists). Scope placement (branch /
 * zone / area) and department_type never move here. Failures carry
 * { code, fields }, never a bare 500.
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
  if (form.code !== undefined) patch.code = form.code
  if (form.description !== undefined) patch.description = form.description
  if (form.status !== undefined) patch.status = form.status
  if (form.leader_person !== undefined) patch.leader_person = form.leader_person

  const updated =
    Object.keys(patch).length > 0
      ? await updateItem<Record<string, unknown>>(event, scope, 'departments', id, patch)
      : row

  if (form.leader_person !== undefined && form.leader_person !== null) {
    const leaderPerson = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      form.leader_person,
      { fields: ['id', 'branch'] },
    )
    const leaderBranch =
      deptBranch ?? (leaderPerson.branch ? String(leaderPerson.branch) : null)
    const leaders = await listItems<Record<string, unknown>>(
      event,
      scope,
      'people_departments',
      {
        filter: {
          _and: [
            { departments: { _eq: id } },
            { role: { _eq: 'leader' } },
            { status: { _eq: 'active' } },
          ],
        },
        fields: ['id', 'people'],
        limit: -1,
      },
    )
    for (const leader of leaders.data) {
      if (String(leader.people) !== form.leader_person) {
        await updateItem(event, scope, 'people_departments', String(leader.id), {
          role: 'member',
        })
      }
    }
    const existing = await listItems<Record<string, unknown>>(
      event,
      scope,
      'people_departments',
      {
        filter: {
          _and: [{ departments: { _eq: id } }, { people: { _eq: form.leader_person } }],
        },
        fields: ['id', 'status'],
        limit: 1,
      },
    )
    const current = existing.data[0]
    if (current && current.status !== 'active') {
      await updateItem(event, scope, 'people_departments', String(current.id), {
        status: 'active',
        role: 'leader',
      })
    } else if (!current) {
      await createItem(event, scope, 'people_departments', {
        departments: id,
        people: form.leader_person,
        role: 'leader',
        joined_at: new Date().toISOString().slice(0, 10),
        status: 'active',
        branch: leaderBranch,
        zone: deptZone,
      })
    }
  }

  return {
    data: { ...updated, id: String((updated as Record<string, unknown>).id ?? id) },
  }
})
