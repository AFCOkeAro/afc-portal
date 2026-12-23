import { teachingRosterSaveSchema } from '@afc/shared'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { saveTeachingRoster } from '../../utils/teaching-roster'

/**
 * PUT /api/sunday-school/teaching-roster — save the weekly teaching roster.
 *
 * Assigns teachers/assistants across classes for one Sunday. Existing class
 * registers for that Sunday are updated; registers are created only for
 * classes that receive an assignment. No permanent class teacher is stored.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'sunday_school_registers', 'create') &&
    !can(scope, 'sunday_school_registers', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot update Sunday School registers',
      data: { code: 'forbidden' },
    })
  }
  const parsed = teachingRosterSaveSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  try {
    const data = await saveTeachingRoster(event, scope, parsed.data)
    return { data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
