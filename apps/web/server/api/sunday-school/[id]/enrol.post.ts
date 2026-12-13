import { sundaySchoolEnrolSchema } from '@afc/shared'
import {
  assertEnrolmentEligible,
  findSundayClass,
  syncSundayStudentsCount,
} from '../../../utils/sunday-school'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * POST /api/sunday-school/:id/enrol — enrol one branch member in the class.
 *
 * Strictly by age (board Dec 2026): the person's age from date of birth
 * must sit inside the class age band, and gender-split classes match by
 * recorded gender. Branch classes take only members of that branch;
 * branches link their own members, area staff anyone in scope.
 * Enrolment is people.sunday_school_class (one class at a time); the
 * denormalised students_count is resynced for both classes involved.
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
    const classRow = await findSundayClass(event, scope, id)
    const person = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      personId,
      { fields: ['id', 'branch', 'date_of_birth', 'gender', 'sunday_school_class'] },
    )
    const personBranch = person.branch ? String(person.branch) : null
    if (classRow.branch) {
      if (personBranch !== classRow.branch) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Only members of this class branch can enrol',
          data: { code: 'branch_mismatch' },
        })
      }
    } else if (
      !scope.isArea &&
      !(personBranch && scope.branchIds.includes(personBranch))
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That person is outside your scope',
        data: { code: 'person_out_of_scope' },
      })
    }

    const age = assertEnrolmentEligible(
      {
        date_of_birth: (person.date_of_birth as string | null) ?? null,
        gender: (person.gender as string | null) ?? null,
      },
      classRow,
    )

    const previousClass = person.sunday_school_class
      ? String(person.sunday_school_class)
      : null
    await updateItem(event, scope, 'people', personId, {
      sunday_school_class: id,
    })
    await syncSundayStudentsCount(event, scope, id)
    if (previousClass && previousClass !== id) {
      await syncSundayStudentsCount(event, scope, previousClass)
    }
    return { data: { person: personId, class: id, age } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
