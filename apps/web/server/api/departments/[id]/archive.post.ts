import { departmentArchiveSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * POST /api/departments/:id/archive — archive a department (UX round 4).
 * Delete means archive: status flips to inactive, the row stays for audit
 * and member history. Admins and the area team hold this; branch staff see
 * their own branch units. Reactivate by PATCHing status back to active.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'update')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A department id is required' })
  }
  if (scope.positionalOnly) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot archive departments or groups',
      data: { code: 'positional_module_forbidden' },
    })
  }
  if (scope.roles.includes('department_leader') && !scope.isArea) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only area administrators can archive departments or groups',
      data: { code: 'department_archive_forbidden' },
    })
  }
  const parsed = departmentArchiveSchema.safeParse(
    (await readBody(event).catch(() => ({}))) ?? {},
  )
  if (!parsed.success) throwValidation(parsed.error)

  await findScopedItem<Record<string, unknown>>(event, scope, 'departments', id, {
    fields: ['id'],
  })
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'departments',
    id,
    {
      status: 'inactive',
      updated_at: new Date().toISOString(),
    },
  )
  return {
    data: { ...updated, id: String((updated as Record<string, unknown>).id ?? id) },
  }
})
