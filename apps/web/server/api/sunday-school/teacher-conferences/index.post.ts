import { z } from 'zod'
import {
  branchNames,
  findScopedItem,
  getPortalScope,
  requireCan,
  resolveBranch,
  throwValidation,
} from '../../../utils/portal'
import { directusFetch } from '../../../utils/directus'
import { sundaySchoolServerToken } from '../../../utils/teaching-workers'

const schema = z.object({
  branch: z.string().uuid().nullish(),
  conference_date: z.string().date(),
  title: z.string().trim().max(200).nullish(),
  notes: z.string().trim().max(2000).nullish(),
})

/** POST /api/sunday-school/teacher-conferences — open/create a branch conference (idempotent per branch+date). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_registers', 'create')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const branch = resolveBranch(scope, form.branch)
  if (!branch) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose the branch for this conference',
      data: { code: 'validation_error', fields: { branch: 'Required' } },
    })
  }
  await findScopedItem(event, scope, 'branches', branch, { fields: ['id'] })
  let zone: string | null = null
  try {
    const b = await findScopedItem<{ zone?: string | null }>(
      event,
      scope,
      'branches',
      branch,
      { fields: ['zone'] },
    )
    zone = b.zone ? String(b.zone) : null
  } catch {
    // zone stays null
  }
  const token = await sundaySchoolServerToken(event)
  const existing = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/teacher_conferences',
    {
      accessToken: token,
      query: {
        filter: {
          branch: { _eq: branch },
          conference_date: { _eq: form.conference_date },
        },
        fields: 'id,branch,zone,conference_date,title,notes,created_at',
        limit: 1,
      },
    },
  )
  if (existing.data[0]) {
    const names = await branchNames(event, scope).catch(() => new Map<string, string>())
    return {
      data: {
        ...existing.data[0],
        id: String(existing.data[0].id),
        branch_name: names.get(branch) ?? null,
        existing: true,
      },
    }
  }
  const now = new Date().toISOString()
  const created = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/teacher_conferences',
    {
      method: 'POST',
      accessToken: token,
      body: {
        branch,
        zone,
        conference_date: form.conference_date,
        title: form.title ?? null,
        notes: form.notes ?? null,
        created_by: scope.session.user.id,
        created_at: now,
        updated_at: now,
      },
    },
  )
  const names = await branchNames(event, scope).catch(() => new Map<string, string>())
  return {
    data: {
      ...created.data,
      id: String(created.data.id),
      branch_name: names.get(branch) ?? null,
      existing: false,
    },
  }
})
