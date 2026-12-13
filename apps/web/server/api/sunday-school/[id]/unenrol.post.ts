import { sundaySchoolEnrolSchema } from '@afc/shared'
import { findSundayClass, syncSundayStudentsCount } from '../../../utils/sunday-school'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * POST /api/sunday-school/:id/unenrol — remove a member from the class
 * (clears people.sunday_school_class when it points at this class).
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
    const person = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      personId,
      { fields: ['id', 'sunday_school_class'] },
    )
    if (String(person.sunday_school_class ?? '') !== id) {
      throw createError({
        statusCode: 422,
        statusMessage: 'That person is not enrolled in this class',
        data: { code: 'not_enrolled' },
      })
    }
    await updateItem(event, scope, 'people', personId, {
      sunday_school_class: null,
    })
    await syncSundayStudentsCount(event, scope, id)
    return { data: { person: personId, class: id, enrolled: false } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
