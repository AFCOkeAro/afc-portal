import { resolveWeeklyAccess, weeklyFetch } from '../../../utils/attendance-weekly'
import { branchNames, throwStoreUnavailable } from '../../../utils/portal'

/**
 * GET /api/attendance/sheets/access — who is opening the weekly sheet
 * (staff session or branch PIN) and which branches they may open.
 */
export default defineEventHandler(async (event) => {
  const access = await resolveWeeklyAccess(event)
  if (!access) return { data: { via: null, branches: [] } }
  try {
    if (access.via === 'pin') {
      const row = await weeklyFetch<{ data: { name: string } }>(
        event,
        access.token,
        `/items/branches/${access.branchId}`,
        { query: { fields: 'name' } },
      )
      return {
        data: {
          via: 'pin',
          branches: [{ id: access.branchId, name: row.data.name }],
        },
      }
    }
    const scope = access.scope
    const names = await branchNames(event, scope).catch(() => new Map<string, string>())
    const ids = scope.isArea ? [...names.keys()] : [...scope.branchIds]
    return {
      data: {
        via: 'staff',
        branches: ids.map((id) => ({ id, name: names.get(id) ?? id })),
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_sheet_store', '0152')
  }
})
