import { sundaySchoolEnrolSchema } from '@afc/shared'
import {
  findEnrolment,
  findSundayClass,
  syncSundayStudentsCount,
} from '../../../utils/sunday-school'
import {
  deleteItem,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'

/**
 * POST /api/sunday-school/:id/unenrol — remove the person's enrolment row
 * when it points at this class (otherwise a named 422).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'update')
  requireCan(scope, 'people', 'update')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A class id is required' })

  const parsed = sundaySchoolEnrolSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const personId = parsed.data.person

  try {
    await findSundayClass(event, scope, id)
    await findScopedItem(event, scope, 'people', personId, { fields: ['id'] })
    const enrolment = await findEnrolment(event, scope, personId)
    if (!enrolment || enrolment.class !== id) {
      throw createError({
        statusCode: 422,
        statusMessage: 'That person is not enrolled in this class',
        data: { code: 'not_enrolled' },
      })
    }
    await deleteItem(event, scope, 'sunday_school_enrolments', enrolment.id)
    await syncSundayStudentsCount(event, scope, id)
    return { data: { person: personId, class: id, enrolled: false } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
