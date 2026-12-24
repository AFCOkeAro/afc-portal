import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { getPortalScope } from '../../../utils/portal'

interface SheetRow {
  id: string
  branch: string | null
  kind: string
  service_date: string | null
  special_program: string | null
}

/**
 * DELETE /api/attendance/sheets/:id — super-admin removal of a saved sheet
 * (for example an erroneous special-program attendance record).
 *
 * Deletes the sheet's linked sessions first (which cascades attendance
 * counts, records, speakers and session activities) and then the sheet
 * itself (which cascades conference roster marks).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!scope.roles.includes('super_admin')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only a super admin can delete a saved attendance sheet',
      data: { code: 'super_admin_required' },
    })
  }
  const id = String(getRouterParam(event, 'id') ?? '').trim()
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid attendance sheet id is required',
      data: { code: 'sheet_id_required' },
    })
  }
  const token = await directusAdminToken(event)
  const sheetRes = await directusFetch<{ data: SheetRow | null }>(
    event,
    `/items/attendance_sheets/${encodeURIComponent(id)}`,
    {
      accessToken: token,
      query: { fields: 'id,branch,kind,service_date,special_program' },
    },
  )
  const sheet = sheetRes.data
  if (!sheet) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That attendance sheet was not found',
      data: { code: 'sheet_not_found' },
    })
  }
  const sessions = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/attendance_sessions',
    {
      accessToken: token,
      query: {
        filter: { sheet_id: { _eq: id } },
        fields: 'id',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ id: string }> }))
  let sessionsDeleted = 0
  for (const session of sessions.data ?? []) {
    await directusFetch(
      event,
      `/items/attendance_sessions/${encodeURIComponent(String(session.id))}`,
      {
        method: 'DELETE',
        accessToken: token,
      },
    )
    sessionsDeleted += 1
  }
  // Remove any sessionless roster marks explicitly (also covered by FK cascade).
  const rosterMarks = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/conference_roster_marks',
    {
      accessToken: token,
      query: { filter: { sheet: { _eq: id } }, fields: 'id', limit: -1 },
    },
  ).catch(() => ({ data: [] as Array<{ id: string }> }))
  for (const mark of rosterMarks.data ?? []) {
    await directusFetch(
      event,
      `/items/conference_roster_marks/${encodeURIComponent(String(mark.id))}`,
      { method: 'DELETE', accessToken: token },
    ).catch(() => null)
  }
  await directusFetch(event, `/items/attendance_sheets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return {
    data: {
      deleted: true,
      id,
      branch: sheet.branch,
      kind: sheet.kind,
      service_date: sheet.service_date,
      special_program: sheet.special_program,
      sessions_deleted: sessionsDeleted,
      roster_marks_deleted: (rosterMarks.data ?? []).length,
    },
  }
})
