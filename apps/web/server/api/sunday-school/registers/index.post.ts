import {
  branchPlacement,
  findSundayClass,
  syncExtendedSundaySchoolSession,
} from '../../../utils/sunday-school'
import { assertTeachingWorker } from '../../../utils/teaching-workers'
import { sundaySchoolRegisterCreateSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'

const REGISTER_FIELDS = [
  'id',
  'class',
  'branch',
  'zone',
  'service_date',
  'teacher_person',
  'teacher_assistant_person',
  'combined_class',
  'extended_into_devotional',
  'notes',
  'created_at',
  'updated_at',
]

/**
 * POST /api/sunday-school/registers — open (or reopen) one class's Sunday
 * register with its teacher of the day. Idempotent per (class, date): an
 * existing register for that Sunday is returned instead of duplicating.
 * Dates must be Sundays (registers are weekly, every Sunday).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_registers', 'create')

  const parsed = sundaySchoolRegisterCreateSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const date = new Date(`${form.service_date}T12:00:00`)
  if (Number.isNaN(date.getTime()) || date.getDay() !== 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'A Sunday School register date must be a Sunday',
      data: { code: 'not_a_sunday', fields: { service_date: 'Must be a Sunday' } },
    })
  }

  try {
    const classRow = await findSundayClass(event, scope, form.class)
    let teacherPerson: string | null = form.teacher_person ?? null
    if (teacherPerson) {
      await assertTeachingWorker(event, scope, teacherPerson)
    } else {
      teacherPerson = null
    }
    let assistantPerson: string | null = form.teacher_assistant_person ?? null
    if (assistantPerson) {
      await assertTeachingWorker(event, scope, assistantPerson)
    } else {
      assistantPerson = null
    }

    const existing = await listItems<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_registers',
      {
        filter: mergeFilters(
          { class: { _eq: form.class }, service_date: { _eq: form.service_date } },
          scopeFilter(scope),
        ),
        fields: REGISTER_FIELDS,
        limit: 1,
      },
    )
    if (existing.data[0]) {
      if (form.extended_into_devotional === true) {
        await syncExtendedSundaySchoolSession(
          event,
          {
            branch: classRow.branch,
            zone: classRow.zone,
            service_date: form.service_date,
          },
          true,
          scope.session.user.id,
        )
      }
      return { data: existing.data[0], existing: true }
    }

    const placed = classRow.zone
      ? { zone: classRow.zone, area: classRow.area }
      : await branchPlacement(event, scope, classRow.branch)
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_registers',
      {
        class: form.class,
        branch: classRow.branch,
        zone: classRow.zone ?? placed.zone,
        service_date: form.service_date,
        teacher_person: teacherPerson,
        teacher_assistant_person: assistantPerson,
        combined_class: form.combined_class === true,
        extended_into_devotional: form.extended_into_devotional === true,
        notes: form.notes ?? null,
        created_by: scope.session.user.id,
      },
    )
    if (form.extended_into_devotional === true) {
      await syncExtendedSundaySchoolSession(
        event,
        {
          branch: classRow.branch,
          zone: classRow.zone ?? placed.zone,
          service_date: form.service_date,
        },
        true,
        scope.session.user.id,
      )
    }
    return { data: created, existing: false }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
