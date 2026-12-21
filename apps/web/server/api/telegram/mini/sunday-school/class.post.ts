import { sundaySchoolClassCreateSchema } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'

/**
 * POST /api/telegram/mini/sunday-school/class — create a Sunday School
 * class from Telegram. Allowed for staff with class-create permission and
 * for linked branch/zone/area pastor-leaders within their own scope.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canCreateSundaySchoolClass) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot create Sunday School classes',
      data: { code: 'forbidden' },
    })
  }
  const parsed = sundaySchoolClassCreateSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the Sunday School class fields',
      data: { code: 'validation_error' },
    })
  }
  const form = parsed.data
  const branchId = form.branch ? String(form.branch) : (access.branches[0]?.id ?? null)
  if (branchId && !miniBranchInScope(access, branchId)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  if (!branchId && !access.scope.isArea) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose a branch for this class',
      data: { code: 'class_branch_required' },
    })
  }
  const token = access.scope.token
  let zone: string | null = form.zone ?? null
  let area: string | null = form.area ?? null
  let branch: string | null = branchId
  if (branch) {
    const branchRow = await directusFetch<{
      data: { id: string; zone?: string | null; area?: string | null } | null
    }>(event, `/items/branches/${branch}`, {
      accessToken: token,
      query: { fields: 'id,zone,area' },
    }).catch(() => ({ data: null }))
    if (!branchRow.data) {
      throw createError({ statusCode: 404, statusMessage: 'Branch not found' })
    }
    branch = String(branchRow.data.id)
    zone = branchRow.data.zone ? String(branchRow.data.zone) : zone
    area = branchRow.data.area ? String(branchRow.data.area) : area
  } else if (!area && access.profileUnit?.kind === 'area') {
    area = access.profileUnit.id
  }
  const created = await directusFetch<{
    data: { id: string; class_name?: string | null; branch?: string | null }
  }>(event, '/items/sunday_school_classes', {
    method: 'POST',
    accessToken: token,
    body: {
      class_name: form.class_name,
      branch,
      zone,
      area,
      level: form.level ?? null,
      age_min: form.age_min ?? null,
      age_max: form.age_max ?? null,
      language: form.language ?? null,
      gender: form.gender ?? 'all',
      teacher: null,
      students_count: 0,
      status: form.status ?? 'active',
    },
  }).catch((error) => {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'The Sunday School store is unavailable',
      data: { code: 'store_unavailable' },
    })
  })
  return {
    data: {
      id: String(created.data.id),
      class_name: created.data.class_name ?? form.class_name,
      branch,
      zone,
      area,
    },
  }
})
