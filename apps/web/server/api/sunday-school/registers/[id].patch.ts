import { sundaySchoolRegisterPatchSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * PATCH /api/sunday-school/registers/:id — reassign the teacher of the day
 * or edit notes. Class/date are immutable (one register per Sunday).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_registers', 'update')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A register id is required' })

  const parsed = sundaySchoolRegisterPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  try {
    await findScopedItem(event, scope, 'sunday_school_registers', id, {
      fields: ['id'],
      scope: scopeFilter(scope),
    })
    if (form.teacher_person) {
      await findScopedItem(event, scope, 'people', form.teacher_person, {
        fields: ['id'],
      })
    }
    const patch: Record<string, unknown> = {}
    if (form.teacher_person !== undefined) patch.teacher_person = form.teacher_person
    if (form.notes !== undefined) patch.notes = form.notes
    patch.updated_at = new Date().toISOString()
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_registers',
      id,
      patch,
    )
    return { data: { ...updated, id: String(updated.id ?? id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
