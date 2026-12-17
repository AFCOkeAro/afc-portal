import { z } from 'zod'
import { coachingProgrammeScopeFilter } from '../../../utils/campus'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const schema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  exam: z.enum(['waec', 'utme', 'both', 'other']).optional(),
  year: z.number().int().min(1900).max(2100).nullish(),
  status: z.enum(['active', 'inactive']).optional(),
})

/** PATCH /api/campus/programmes/:id — edit a coaching programme (e.g. WAEC & UTME). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'coaching_programmes', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A programme id is required' })
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const scopeFilter = await coachingProgrammeScopeFilter(event, scope, {})
  await findScopedItem(event, scope, 'coaching_programmes', id, {
    fields: ['id'],
    scope: scopeFilter,
  })
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const key of ['name', 'exam', 'year', 'status'] as const) {
    if (parsed.data[key] !== undefined) body[key] = parsed.data[key]
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'coaching_programmes',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id ?? id) } }
})
