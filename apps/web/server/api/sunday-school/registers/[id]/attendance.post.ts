import { sundaySchoolAttendanceMarkSchema } from '@afc/shared'
import {
  createItem,
  deleteItem,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
} from '../../../../utils/portal'

/**
 * POST /api/sunday-school/registers/:id/attendance — mark the present set
 * for one Sunday register. Replace semantics: existing marks are cleared
 * and the submitted present ids re-inserted (present-only storage), so
 * re-saving after corrections is exact. Every id must be enrolled in the
 * register's class (422 named otherwise).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_attendance', 'create')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A register id is required' })

  const parsed = sundaySchoolAttendanceMarkSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const presentIds = [...new Set(parsed.data.present)]

  try {
    const register = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_registers',
      id,
      {
        fields: ['id', 'class', 'branch', 'zone', 'service_date'],
        scope: scopeFilter(scope),
      },
    )

    const enrolments = await listItems<{ person: string | null }>(
      event,
      scope,
      'sunday_school_enrolments',
      {
        filter: mergeFilters(
          { class: { _eq: String(register.class) } },
          scopeFilter(scope),
        ),
        fields: ['person'],
        limit: -1,
      },
    )
    const enrolledIds = new Set(
      enrolments.data
        .map((r) => r.person)
        .filter((v): v is string => typeof v === 'string' && v.length > 0),
    )
    const notEnrolled = presentIds.filter((personId) => !enrolledIds.has(personId))
    if (notEnrolled.length > 0) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Some marked people are not enrolled in this class',
        data: {
          code: 'not_enrolled',
          fields: { present: 'Contains people outside the class' },
        },
      })
    }

    const existing = await listItems<{ id: string | number }>(
      event,
      scope,
      'sunday_school_attendance',
      {
        filter: { register: { _eq: id } },
        fields: ['id'],
        limit: -1,
      },
    )
    for (const row of existing.data) {
      await deleteItem(event, scope, 'sunday_school_attendance', String(row.id))
    }
    for (const personId of presentIds) {
      await createItem(event, scope, 'sunday_school_attendance', {
        register: id,
        person: personId,
        branch: register.branch ? String(register.branch) : null,
        zone: register.zone ? String(register.zone) : null,
        present: true,
      })
    }
    return {
      data: {
        register: id,
        present_count: presentIds.length,
        enrolled_count: enrolledIds.size,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0020')
  }
})
