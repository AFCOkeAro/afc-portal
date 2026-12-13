import { sundaySchoolClassPatchSchema } from '@afc/shared'
import { findSundayClass } from '../../utils/sunday-school'
import {
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'

/**
 * PATCH /api/sunday-school/:id — edit class name/level/age band/language/
 * gender/status. Placement (branch/zone/area) is immutable through the
 * portal, matching the departments precedent: moving a class between
 * branches is a board action, never a silent side effect of an edit.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'update')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A class id is required' })

  const parsed = sundaySchoolClassPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  try {
    const current = await findSundayClass(event, scope, id)
    const ageMin = form.age_min === undefined ? current.age_min : form.age_min
    const ageMax = form.age_max === undefined ? current.age_max : form.age_max
    if (ageMin != null && ageMax != null && ageMax < ageMin) {
      throw createError({
        statusCode: 422,
        statusMessage: 'age_max must be at least age_min',
        data: { code: 'invalid_age_band', fields: { age_max: 'Must be >= age_min' } },
      })
    }
    const patch: Record<string, unknown> = {}
    if (form.class_name !== undefined) patch.class_name = form.class_name
    if (form.level !== undefined) patch.level = form.level
    if (form.age_min !== undefined) patch.age_min = form.age_min
    if (form.age_max !== undefined) patch.age_max = form.age_max
    if (form.language !== undefined) patch.language = form.language
    if (form.gender !== undefined) patch.gender = form.gender
    if (form.status !== undefined) patch.status = form.status
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_classes',
      id,
      patch,
    )
    return { data: { ...updated, id: String(updated.id ?? id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
