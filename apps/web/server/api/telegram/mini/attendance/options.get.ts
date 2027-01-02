import { directusFetch } from '../../../../utils/directus'
import { resolvePrayerRoomTimes } from '@afc/shared'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'

function mapBibleCentres(
  rows: Array<{ id: string; name?: string | null; status?: string | null }>,
): Array<{ id: string; name: string; status: string | null }> {
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name ?? 'Bible Study Centre'),
    status: row.status ?? null,
  }))
}

/**
 * GET /api/telegram/mini/attendance/options?branch=
 * Lightweight catalogues for the quick attendance form: Sunday School class
 * rows so ushers mark Teachers + each class for the selected branch.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canSubmitAttendance) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit attendance',
      data: { code: 'forbidden' },
    })
  }
  const query = getQuery(event)
  const branch =
    typeof query.branch === 'string' && query.branch
      ? query.branch
      : (access.branches[0]?.id ?? '')
  if (!branch || !miniBranchInScope(access, branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const token = access.scope.token
  const [classesRes, bscsRes, branchRes, membersRes] = await Promise.all([
    directusFetch<{
      data: Array<{
        id: string
        class_name?: string | null
        level?: string | null
      }>
    }>(event, '/items/sunday_school_classes', {
      accessToken: token,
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
        id: string
        class_name?: string | null
        level?: string | null
      }>,
    })),
    directusFetch<{
      data: Array<{ id: string; name?: string | null; status?: string | null }>
    }>(event, '/items/bible_study_centres', {
      accessToken: token,
      query: {
        filter: { parent_branch: { _eq: branch } },
        fields: 'id,name,status',
        sort: 'name',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{ id: string; name?: string | null; status?: string | null }>,
    })),
    directusFetch<{
      data: {
        id?: string
        prayer_room_time_1?: string | null
        prayer_room_time_2?: string | null
      } | null
    }>(event, `/items/branches/${branch}`, {
      accessToken: token,
      query: { fields: 'id,prayer_room_time_1,prayer_room_time_2' },
    }).catch(() => ({ data: null })),
    directusFetch<{
      data: Array<{
        id: string
        first_name?: string | null
        last_name?: string | null
      }>
    }>(event, '/items/people', {
      accessToken: token,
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
        id: string
        first_name?: string | null
        last_name?: string | null
      }>,
    })),
  ])
  return {
    data: {
      branch,
      classes: (classesRes.data ?? []).map((row) => ({
        id: String(row.id),
        name: String(row.class_name ?? 'Class'),
        level: row.level ?? null,
      })),
      bibleStudyCentres: mapBibleCentres(bscsRes.data ?? []),
      prayerRoomTimes: resolvePrayerRoomTimes(
        branchRes.data?.prayer_room_time_1,
        branchRes.data?.prayer_room_time_2,
      ),
      members: (membersRes.data ?? [])
        .map((row) => ({
          id: String(row.id),
          name:
            [row.first_name, row.last_name]
              .map((part) => String(part ?? '').trim())
              .filter(Boolean)
              .join(' ') || 'Member',
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    },
  }
})
