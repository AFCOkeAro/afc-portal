import { sundaySchoolRegisterPatchSchema } from '@afc/shared'
import { assertTeachingWorker } from '../../../utils/teaching-workers'
import { syncExtendedSundaySchoolSession } from '../../../utils/sunday-school'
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
    const register = await findScopedItem<{
      id: string
      branch?: string | null
      zone?: string | null
      service_date?: string | null
    }>(event, scope, 'sunday_school_registers', id, {
      fields: ['id', 'branch', 'zone', 'service_date'],
      scope: scopeFilter(scope),
    })
    if (form.teacher_person) {
      await assertTeachingWorker(event, scope, form.teacher_person)
    }
    if (form.teacher_assistant_person) {
      await assertTeachingWorker(event, scope, form.teacher_assistant_person)
    }
    const patch: Record<string, unknown> = {}
    if (form.teacher_person !== undefined) patch.teacher_person = form.teacher_person
    if (form.teacher_assistant_person !== undefined) {
      patch.teacher_assistant_person = form.teacher_assistant_person
    }
    if (form.combined_class !== undefined) patch.combined_class = form.combined_class
    if (form.extended_into_devotional !== undefined) {
      patch.extended_into_devotional = form.extended_into_devotional
    }
    if (form.notes !== undefined) patch.notes = form.notes
    patch.updated_at = new Date().toISOString()
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_registers',
      id,
      patch,
    )
    if (form.extended_into_devotional !== undefined) {
      await syncExtendedSundaySchoolSession(
        event,
        {
          branch: register.branch ?? null,
          zone: register.zone ?? null,
          service_date: register.service_date ? String(register.service_date) : '',
        },
        form.extended_into_devotional,
        scope.session.user.id,
      )
    }
    return { data: { ...updated, id: String(updated.id ?? id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
