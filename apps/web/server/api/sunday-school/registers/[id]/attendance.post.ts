import { sundaySchoolAttendanceMarkSchema } from '@afc/shared'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'

/**
 * POST /api/sunday-school/registers/:id/attendance — mark the present set
 * for one Sunday register. Replace semantics via upsert: submitted present
 * ids are marked present and previously present ids are marked absent, so
 * re-saving after corrections is exact without needing DELETE on the
 * attendance rows (built-in branch/zone/volunteer grants are create/read/
 * update). Every id must be enrolled in the register's class (422 named
 * otherwise).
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

    const existing = await listItems<{
      id: string | number
      person: string | null
      present: boolean | null
    }>(event, scope, 'sunday_school_attendance', {
      filter: { register: { _eq: id } },
      fields: ['id', 'person', 'present'],
      limit: -1,
    })
    const existingByPerson = new Map(
      existing.data
        .filter((row) => typeof row.person === 'string' && row.person.length > 0)
        .map((row) => [String(row.person), row]),
    )
    const presentSet = new Set(presentIds)
    for (const personId of presentIds) {
      const current = existingByPerson.get(personId)
      if (current) {
        if (current.present !== true) {
          await updateItem(event, scope, 'sunday_school_attendance', String(current.id), {
            present: true,
          })
        }
      } else {
        await createItem(event, scope, 'sunday_school_attendance', {
          register: id,
          person: personId,
          branch: register.branch ? String(register.branch) : null,
          zone: register.zone ? String(register.zone) : null,
          present: true,
        })
      }
    }
    for (const [personId, current] of existingByPerson) {
      if (presentSet.has(personId) || current.present === false) continue
      await updateItem(event, scope, 'sunday_school_attendance', String(current.id), {
        present: false,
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
