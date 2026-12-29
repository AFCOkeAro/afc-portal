import { z } from 'zod'
import { COACHING_STUDENT_FIELDS, programmeChildFilter } from '../../../utils/campus'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const schema = z.object({
  subjects: z.array(z.string().trim().min(1).max(200)).optional(),
  status: z.enum(['active', 'inactive']).optional(),
  registration_date: z.string().date().nullish(),
})

/** PATCH /api/campus/coaching-students/:id — edit a student's coaching subjects. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'coaching_students', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({
      statusCode: 400,
      statusMessage: 'A coaching student id is required',
    })
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const scopeFilter = await programmeChildFilter(event, scope)
  await findScopedItem(event, scope, 'coaching_students', id, {
    fields: COACHING_STUDENT_FIELDS,
    scope: scopeFilter,
  })
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (parsed.data.subjects !== undefined) {
    body.subjects = [
      ...new Set(parsed.data.subjects.map((s) => s.trim()).filter(Boolean)),
    ]
  }
  if (parsed.data.status !== undefined) body.status = parsed.data.status
  if (parsed.data.registration_date !== undefined)
    body.registration_date = parsed.data.registration_date
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'coaching_students',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id ?? id) } }
})
