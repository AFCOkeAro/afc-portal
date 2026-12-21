import {
  resolveSundaySchoolAgeBand,
  sundaySchoolAgeBandIssue,
  sundaySchoolClassPatchSchema,
} from '@afc/shared'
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
    const level = form.level === undefined ? current.level : form.level
    const band = resolveSundaySchoolAgeBand({
      level,
      age_min: form.age_min === undefined ? current.age_min : form.age_min,
      age_max: form.age_max === undefined ? current.age_max : form.age_max,
    })
    const issue = sundaySchoolAgeBandIssue({
      level,
      age_min: band.age_min ?? null,
      age_max: band.age_max ?? null,
    })
    if (issue) {
      throw createError({
        statusCode: 422,
        statusMessage: issue,
        data: { code: 'invalid_age_band', fields: { age_max: issue } },
      })
    }
    const patch: Record<string, unknown> = {}
    if (form.class_name !== undefined) patch.class_name = form.class_name
    if (form.level !== undefined) patch.level = form.level
    if (band.age_min !== undefined || level === 'junior' || level === 'senior') {
      patch.age_min = band.age_min ?? null
    }
    if (band.age_max !== undefined || level === 'junior' || level === 'senior') {
      patch.age_max = band.age_max ?? null
    }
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
