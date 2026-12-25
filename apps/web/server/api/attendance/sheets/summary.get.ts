import { lastSundayKey } from '@afc/shared'
import { resolveWeeklyAccess, weeklyFetch } from '../../../utils/attendance-weekly'
import { loadAttendanceSummaryReport } from '../../../utils/attendance-summary'

/**
 * GET /api/attendance/sheets/summary — branch / zone / area Sunday attendance
 * summary for the printable reports. Access: staff session or branch/zone PIN.
 */
export default defineEventHandler(async (event) => {
  const access = await resolveWeeklyAccess(event)
  if (!access) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in or enter your branch PIN to open attendance reports',
      data: { code: 'weekly_access_required' },
    })
  }
  const query = getQuery(event)
  const rawScope = typeof query.scope_type === 'string' ? query.scope_type : 'branch'
  const scopeType =
    rawScope === 'zone' || rawScope === 'area' || rawScope === 'branch'
      ? rawScope
      : 'branch'
  const scopeId =
    typeof query.scope_id === 'string' && query.scope_id.trim()
      ? query.scope_id.trim()
      : typeof query.branch === 'string' && query.branch.trim()
        ? query.branch.trim()
        : typeof query.zone === 'string' && query.zone.trim()
          ? query.zone.trim()
          : typeof query.area === 'string' && query.area.trim()
            ? query.area.trim()
            : ''
  const date =
    typeof query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date)
      ? query.date
      : lastSundayKey()

  try {
    if (access.via === 'pin') {
      if (scopeType === 'branch') {
        if (access.pinKind === 'branch') {
          if (scopeId !== access.branchId) {
            throw createError({
              statusCode: 403,
              statusMessage: 'That branch is outside your branch code',
              data: { code: 'branch_out_of_scope' },
            })
          }
        } else {
          const rows = await weeklyFetch<{ data: Array<{ id: string }> }>(
            event,
            access.token,
            '/items/branches',
            {
              query: {
                filter: {
                  _and: [
                    { id: { _eq: scopeId } },
                    { zone: { _eq: access.zoneId ?? '' } },
                  ],
                },
                fields: 'id',
                limit: 1,
              },
            },
          ).catch(() => ({ data: [] as Array<{ id: string }> }))
          if (!rows.data[0]) {
            throw createError({
              statusCode: 403,
              statusMessage: 'That branch is outside this zone code',
              data: { code: 'branch_out_of_scope' },
            })
          }
        }
      } else if (scopeType === 'zone') {
        if (access.pinKind !== 'zone' || access.zoneId !== scopeId) {
          throw createError({
            statusCode: 403,
            statusMessage: 'That zone is outside your zone code',
            data: { code: 'zone_out_of_scope' },
          })
        }
      } else {
        throw createError({
          statusCode: 403,
          statusMessage: 'Area reports need a staff sign-in',
          data: { code: 'area_out_of_scope' },
        })
      }
    } else if (!access.scope.isArea) {
      const scope = access.scope
      const isAdmin = scope.roles.some((role) =>
        ['super_admin', 'admin', 'area_admin'].includes(role),
      )
      if (!isAdmin) {
        if (scopeType === 'branch' && !scope.branchIds.includes(scopeId)) {
          throw createError({
            statusCode: 403,
            statusMessage: 'That branch is outside your scope',
            data: { code: 'branch_out_of_scope' },
          })
        }
        if (scopeType === 'zone' && !scope.zoneIds.includes(scopeId)) {
          throw createError({
            statusCode: 403,
            statusMessage: 'That zone is outside your scope',
            data: { code: 'zone_out_of_scope' },
          })
        }
        if (scopeType === 'area' && !(scope.areaId && String(scope.areaId) === scopeId)) {
          throw createError({
            statusCode: 403,
            statusMessage: 'That area is outside your scope',
            data: { code: 'area_out_of_scope' },
          })
        }
      }
    }
    if (scopeType !== 'area' && !scopeId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose a branch, zone or area for the summary',
        data: { code: 'scope_id_required' },
      })
    }
    if (scopeType === 'area' && !scopeId) {
      const areaRows =
        access.via === 'staff' && access.scope.areaId ? [String(access.scope.areaId)] : []
      if (!areaRows[0] && access.via === 'pin') {
        throw createError({ statusCode: 400, statusMessage: 'Choose an area' })
      }
      if (!areaRows[0]) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Choose an area for the summary',
          data: { code: 'scope_id_required' },
        })
      }
      const report = await loadAttendanceSummaryReport(event, access.token, {
        date,
        scopeType,
        areaId: areaRows[0],
      })
      return { data: report }
    }
    const report = await loadAttendanceSummaryReport(event, access.token, {
      date,
      scopeType,
      branchId: scopeType === 'branch' ? scopeId : null,
      zoneId: scopeType === 'zone' ? scopeId : null,
      areaId: scopeType === 'area' ? scopeId : null,
    })
    return { data: report }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Attendance summary is temporarily unavailable',
      data: { code: 'attendance_summary_unavailable' },
    })
  }
})
