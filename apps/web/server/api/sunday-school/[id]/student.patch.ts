import { sundaySchoolStudentCareSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * PATCH /api/sunday-school/:id/student — save a student's class note and
 * temporary-away category (in school / travelling / sick / other). Temporary
 * away is not an ordinary absence: class and register counts exclude it.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_classes', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A class id is required' })
  const parsed = sundaySchoolStudentCareSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  try {
    await findScopedItem(event, scope, 'sunday_school_classes', id, {
      fields: ['id'],
      scope: scope.isArea
        ? {}
        : { _or: [{ branch: { _in: scope.branchIds } }, { branch: { _null: true } }] },
    })
    const enrolment = await listItems<{ id: string }>(
      event,
      scope,
      'sunday_school_enrolments',
      {
        filter: mergeFilters(
          { class: { _eq: id }, person: { _eq: form.person } },
          scopeFilter(scope),
        ),
        fields: ['id'],
        limit: 1,
      },
    )
    const current = enrolment.data[0]
    if (!current) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That student is not enrolled in this class',
        data: { code: 'enrolment_not_found' },
      })
    }
    const patch: Record<string, unknown> = {}
    if (form.notes !== undefined) patch.notes = form.notes || null
    if (form.away_status !== undefined) {
      patch.away_status = form.away_status || null
      if (!form.away_status) patch.away_note = null
    }
    if (form.away_note !== undefined && form.away_status !== null) {
      patch.away_note = form.away_note || null
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_enrolments',
      String(current.id),
      patch,
    )
    return { data: { ...updated, id: String(updated.id ?? current.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'sunday_school_store', '0242')
  }
})
