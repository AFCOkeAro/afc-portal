import {
  findScopedItem,
  getPortalScope,
  requireCan,
  updateItem,
} from '../../../../utils/portal'

const ADMIN_ROLES = ['super_admin', 'area_admin', 'branch_admin', 'zone_admin']

/** POST /api/attendance/sheets/:id/approve — admin approval of a late sheet. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sheets', 'update')
  if (!scope.roles.some((role: string) => ADMIN_ROLES.includes(role))) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only an admin can approve late attendance sheets',
      data: { code: 'admin_required' },
    })
  }
  const id = String(getRouterParam(event, 'id') ?? '').trim()
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A sheet id is required' })
  }
  const body = ((await readBody(event).catch(() => ({}))) ?? {}) as {
    note?: string
  }
  await findScopedItem(event, scope, 'attendance_sheets', id, {
    fields: ['id', 'branch', 'kind', 'service_date', 'approval_status'],
  })
  const now = new Date().toISOString()
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'attendance_sheets',
    id,
    {
      approval_status: 'approved',
      approval_note:
        typeof body.note === 'string' && body.note.trim()
          ? body.note.trim().slice(0, 500)
          : 'Approved by admin',
      approved_by: scope.session.user.id,
      approved_at: now,
      updated_at: now,
    },
  )
  return { data: updated }
})
