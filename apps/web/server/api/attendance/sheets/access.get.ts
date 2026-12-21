import { resolveWeeklyAccess, weeklyFetch } from '../../../utils/attendance-weekly'
import { branchNames, throwStoreUnavailable } from '../../../utils/portal'
import { resolvePrayerRoomTimes } from '@afc/shared'

/**
 * GET /api/attendance/sheets/access — who is opening the weekly sheet
 * (staff session, branch PIN, or zone PIN) and which branches they may
 * open. Branches carry isConferenceCentre (anchor branch of a conference
 * centre) for the Teachers Conference check visibility.
 */
export default defineEventHandler(async (event) => {
  const access = await resolveWeeklyAccess(event)
  if (!access) return { data: { via: null, branches: [] } }
  try {
    const conferenceBranches = new Set<string>()
    try {
      const centres = await weeklyFetch<{
        data: Array<{ branch: string | null; name: string }>
      }>(event, access.token, '/items/conference_centres', {
        query: {
          filter: { status: { _eq: 'active' } },
          fields: 'branch,name',
          limit: -1,
        },
      })
      const branchRows = await weeklyFetch<{
        data: Array<{ id: string | number; name: string }>
      }>(event, access.token, '/items/branches', {
        query: { fields: 'id,name', limit: -1 },
      }).catch(() => ({ data: [] as Array<{ id: string | number; name: string }> }))
      const nameById = new Map(branchRows.data.map((b) => [String(b.id), b.name]))
      for (const centre of centres.data) {
        if (centre.branch && nameById.get(String(centre.branch)) === centre.name) {
          conferenceBranches.add(String(centre.branch))
        }
      }
    } catch {
      // Flag is a form aid; absence just hides the Teachers Conference check.
    }

    if (access.via === 'pin') {
      if (access.pinKind === 'zone') {
        const rows = await weeklyFetch<{
          data: Array<{
            id: string | number
            name: string
            prayer_room_time_1?: string | null
            prayer_room_time_2?: string | null
          }>
        }>(event, access.token, '/items/branches', {
          query: {
            filter: { zone: { _eq: access.zoneId ?? '' }, status: { _eq: 'active' } },
            fields: 'id,name,prayer_room_time_1,prayer_room_time_2',
            sort: 'name',
            limit: -1,
          },
        })
        return {
          data: {
            via: 'pin',
            pinKind: 'zone' as const,
            recordBranchId: access.branchId,
            branches: rows.data.map((b) => ({
              id: String(b.id),
              name: b.name,
              isConferenceCentre: conferenceBranches.has(String(b.id)),
              prayerRoomTimes: resolvePrayerRoomTimes(
                b.prayer_room_time_1,
                b.prayer_room_time_2,
              ),
            })),
          },
        }
      }
      const row = await weeklyFetch<{
        data: {
          name: string
          prayer_room_time_1?: string | null
          prayer_room_time_2?: string | null
        }
      }>(event, access.token, `/items/branches/${access.branchId}`, {
        query: { fields: 'name,prayer_room_time_1,prayer_room_time_2' },
      })
      return {
        data: {
          via: 'pin',
          pinKind: 'branch' as const,
          recordBranchId: access.branchId,
          branches: [
            {
              id: access.branchId,
              name: row.data.name,
              isConferenceCentre: conferenceBranches.has(access.branchId),
              prayerRoomTimes: resolvePrayerRoomTimes(
                row.data.prayer_room_time_1,
                row.data.prayer_room_time_2,
              ),
            },
          ],
        },
      }
    }
    const scope = access.scope
    const names = await branchNames(event, scope).catch(() => new Map<string, string>())
    const ids = scope.isArea ? [...names.keys()] : [...scope.branchIds]
    const configRows =
      ids.length > 0
        ? await weeklyFetch<{
            data: Array<{
              id: string
              prayer_room_time_1?: string | null
              prayer_room_time_2?: string | null
            }>
          }>(event, access.token, '/items/branches', {
            query: {
              filter: { id: { _in: ids } },
              fields: 'id,prayer_room_time_1,prayer_room_time_2',
              limit: -1,
            },
          }).catch(() => ({
            data: [] as Array<{
              id: string
              prayer_room_time_1?: string | null
              prayer_room_time_2?: string | null
            }>,
          }))
        : {
            data: [] as Array<{
              id: string
              prayer_room_time_1?: string | null
              prayer_room_time_2?: string | null
            }>,
          }
    const configById = new Map(
      (configRows.data ?? []).map((row) => [String(row.id), row]),
    )
    return {
      data: {
        via: 'staff',
        branches: ids.map((id) => {
          const config = configById.get(id)
          return {
            id,
            name: names.get(id) ?? id,
            isConferenceCentre: conferenceBranches.has(id),
            prayerRoomTimes: resolvePrayerRoomTimes(
              config?.prayer_room_time_1,
              config?.prayer_room_time_2,
            ),
          }
        }),
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_sheet_store', '0152')
  }
})
