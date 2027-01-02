import {
  assertWeeklyViewAccess,
  resolveWeeklyAccess,
  weeklyFetch,
} from '../../../utils/attendance-weekly'
import { throwStoreUnavailable } from '../../../utils/portal'
import { directusAdminToken } from '../../../utils/directus-admin'
import { resolveBranchAreaId } from '../../../utils/branch-area'
import { resolvePrayerRoomTimes } from '@afc/shared'

function mapMemberRows(
  rows: Array<{
    id: string | number
    first_name?: string | null
    last_name?: string | null
  }>,
): Array<{ id: string; name: string }> {
  return rows
    .map((row) => ({
      id: String(row.id),
      name:
        [row.first_name, row.last_name]
          .map((part) => String(part ?? '').trim())
          .filter(Boolean)
          .join(' ') || 'Member',
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

async function loadAreaMembers(
  event: Parameters<typeof weeklyFetch>[0],
  token: string,
  areaId: string,
  fallback: Array<{ id: string; name: string }>,
): Promise<Array<{ id: string; name: string }>> {
  if (!areaId) return fallback
  try {
    const areaBranches = await weeklyFetch<{
      data: Array<{ id: string | number; status?: string | null }>
    }>(event, token, '/items/branches', {
      query: {
        filter: { area: { _eq: areaId } },
        fields: 'id,status',
        limit: -1,
      },
    })
    const branchIds = (areaBranches.data ?? [])
      .filter((row) => !row.status || String(row.status) === 'active')
      .map((row) => String(row.id))
    if (branchIds.length === 0) return fallback
    const areaPeople = await weeklyFetch<{
      data: Array<{
        id: string | number
        first_name?: string | null
        last_name?: string | null
      }>
    }>(event, token, '/items/people', {
      query: {
        filter: {
          _and: [{ branch: { _in: branchIds } }, { status: { _eq: 'active' } }],
        },
        fields: 'id,first_name,last_name',
        sort: 'first_name,last_name',
        limit: -1,
      },
    })
    return mapMemberRows(areaPeople.data ?? [])
  } catch (error) {
    console.warn('attendance catalogues: area member list unavailable', error)
    return fallback
  }
}

/**
 * GET /api/attendance/sheets/catalogues?branch= — branch catalogues for
 * the weekly form (Sunday School classes + Bible Study centres + whether
 * the branch is a conference centre). Access: staff or branch/zone PIN.
 */
export default defineEventHandler(async (event) => {
  const access = await resolveWeeklyAccess(event)
  if (!access) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in or enter your branch PIN to open attendance sheets',
      data: { code: 'weekly_access_required' },
    })
  }
  const query = getQuery(event)
  const branch = typeof query.branch === 'string' ? query.branch : ''
  if (!branch) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A branch is required',
      data: { code: 'branch_required' },
    })
  }
  await assertWeeklyViewAccess(event, access, branch)

  const token = access.token
  const lookupToken = await directusAdminToken(event).catch(() => token)
  try {
    const [cls, bscs, centres, branchRow, membersRes, feedbackTemplatesRes] =
      await Promise.all([
        weeklyFetch<{
          data: Array<{
            id: string | number
            class_name: string
            level?: string | null
          }>
        }>(event, token, '/items/sunday_school_classes', {
          query: {
            filter: {
              _and: [
                { status: { _eq: 'active' } },
                { _or: [{ branch: { _eq: branch } }, { branch: { _null: true } }] },
              ],
            },
            fields: 'id,class_name,level',
            sort: 'class_name',
            limit: -1,
          },
        }).catch(() => ({
          data: [] as Array<{
            id: string | number
            class_name: string
            level?: string | null
          }>,
        })),
        weeklyFetch<{
          data: Array<{ id: string | number; name: string; status?: string | null }>
        }>(event, token, '/items/bible_study_centres', {
          query: {
            filter: { parent_branch: { _eq: branch } },
            fields: 'id,name,status',
            sort: 'name',
            limit: -1,
          },
        }).catch(() => ({
          data: [] as Array<{
            id: string | number
            name: string
            status?: string | null
          }>,
        })),
        weeklyFetch<{ data: Array<{ branch: string | null; name: string }> }>(
          event,
          token,
          '/items/conference_centres',
          {
            query: {
              filter: { branch: { _eq: branch }, status: { _eq: 'active' } },
              fields: 'branch,name',
              limit: -1,
            },
          },
        ).catch(() => ({ data: [] as Array<{ branch: string | null; name: string }> })),
        weeklyFetch<{
          data: {
            name: string
            area?: string | null
            zone?: string | null
            prayer_room_time_1?: string | null
            prayer_room_time_2?: string | null
          }
        }>(event, lookupToken, `/items/branches/${branch}`, {
          query: { fields: 'name,area,zone,prayer_room_time_1,prayer_room_time_2' },
        }).catch(() => ({
          data: {
            name: '',
            area: null,
            zone: null,
            prayer_room_time_1: null,
            prayer_room_time_2: null,
          },
        })),
        weeklyFetch<{
          data: Array<{
            id: string | number
            first_name?: string | null
            last_name?: string | null
          }>
        }>(event, lookupToken, '/items/people', {
          query: {
            filter: {
              _and: [{ branch: { _eq: branch } }, { status: { _eq: 'active' } }],
            },
            fields: 'id,first_name,last_name',
            sort: 'first_name,last_name',
            limit: -1,
          },
        }).catch(() => ({
          data: [] as Array<{
            id: string | number
            first_name?: string | null
            last_name?: string | null
          }>,
        })),
        weeklyFetch<{ data: Array<{ id: string | number; name: string }> }>(
          event,
          lookupToken,
          '/items/feedback_templates',
          {
            query: { fields: 'id,name', sort: 'name', limit: -1 },
          },
        ).catch(() => ({ data: [] as Array<{ id: string | number; name: string }> })),
      ])
    const branchName = branchRow.data?.name ?? ''
    const members = mapMemberRows(membersRes.data ?? [])
    const areaId = await resolveBranchAreaId(event, lookupToken, branch)
    const areaMembers = await loadAreaMembers(event, lookupToken, areaId, members)
    return {
      data: {
        ssClasses: cls.data.map((c) => ({
          id: String(c.id),
          class_name: c.class_name,
          level: c.level ?? null,
        })),
        bibleStudyCentres: bscs.data.map((b) => ({
          id: String(b.id),
          name: b.name,
          status: b.status ?? null,
        })),
        feedbackTemplates: (feedbackTemplatesRes.data ?? []).map((row) => ({
          id: String(row.id),
          name: row.name,
        })),
        prayerRoomTimes: resolvePrayerRoomTimes(
          branchRow.data?.prayer_room_time_1,
          branchRow.data?.prayer_room_time_2,
        ),
        isConferenceCentreBranch: centres.data.some(
          (c) =>
            branchName.trim() !== '' &&
            c.name.trim().toLowerCase() === branchName.trim().toLowerCase(),
        ),
        members,
        areaMembers,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_sheet_store', '0152')
  }
})
