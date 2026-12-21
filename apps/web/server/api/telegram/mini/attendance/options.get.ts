import { directusFetch } from '../../../../utils/directus'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'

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
  const classesRes = await directusFetch<{
    data: Array<{ id: string; class_name?: string | null }>
  }>(event, '/items/sunday_school_classes', {
    accessToken: token,
    query: {
      filter: {
        _and: [
          { status: { _eq: 'active' } },
          { _or: [{ branch: { _eq: branch } }, { branch: { _null: true } }] },
        ],
      },
      fields: 'id,class_name',
      sort: 'class_name',
      limit: -1,
    },
  }).catch(() => ({ data: [] as Array<{ id: string; class_name?: string | null }> }))
  return {
    data: {
      branch,
      classes: (classesRes.data ?? []).map((row) => ({
        id: String(row.id),
        name: String(row.class_name ?? 'Class'),
      })),
    },
  }
})
