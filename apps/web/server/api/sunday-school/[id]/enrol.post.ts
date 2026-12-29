import { sundaySchoolEnrolSchema } from '@afc/shared'
import {
  assertEnrolmentEligible,
  branchPlacement,
  findEnrolment,
  findSundayClass,
  syncSundayStudentsCount,
} from '../../../utils/sunday-school'
import {
  createItem,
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
 * recorded gender. Branch classes take only members of that branch.
 * Membership lives in sunday_school_enrolments (0151; one current class
 * per person). A person already enrolled in another class must be unenrolled
 * there first — the pool hides them and this route rejects the move, so a
 * class can never silently steal another class's student. people.sunday_
 * school_class remains the legacy level tag and is not touched.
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
      { fields: ['id', 'branch', 'date_of_birth', 'gender'] },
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

    const enrolBranch = classRow.branch ?? personBranch
    const placed = classRow.zone
      ? { zone: classRow.zone }
      : await branchPlacement(event, scope, enrolBranch)
    const enrolZone = classRow.zone ?? placed.zone

    const existing = await findEnrolment(event, scope, personId)
    if (existing && existing.class !== id) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'This person is already enrolled in another class — unenrol them first',
        data: {
          code: 'already_enrolled',
          fields: { person: 'Already enrolled in another class' },
        },
      })
    }
    if (existing) {
      await updateItem(event, scope, 'sunday_school_enrolments', existing.id, {
        class: id,
        branch: enrolBranch,
        zone: enrolZone,
      })
    } else {
      await createItem(event, scope, 'sunday_school_enrolments', {
        person: personId,
        class: id,
        branch: enrolBranch,
        zone: enrolZone,
        enrolled_by: scope.session.user.id,
      })
    }
    await syncSundayStudentsCount(event, scope, id)
    return { data: { person: personId, class: id, age } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
