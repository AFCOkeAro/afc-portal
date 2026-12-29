import { campusStudentScopeFilter, CAMPUS_STUDENT_FIELDS } from '../../../../utils/campus'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { findScopedItem, getPortalScope, requireCan } from '../../../../utils/portal'

/**
 * GET /api/campus/students/:id/contacts — YDD branch-official outreach
 * logs for one undergraduate (0184). The student is verified in scope
 * before the logs are read.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'read')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A student id is required' })
  }
  const scopeFilter = await campusStudentScopeFilter(event, scope, {})
  const student = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'campus_students',
    id,
    { fields: CAMPUS_STUDENT_FIELDS, scope: scopeFilter },
  )
  const serverToken =
    String(useRuntimeConfig(event).directusServerToken ?? '') ||
    (await directusAdminToken(event))
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/undergraduate_contact_logs',
    {
      accessToken: serverToken,
      query: {
        filter: { campus_student: { _eq: id } },
        fields:
          'id,campus_student,contact_date,contact_mode,summary_note,other_mode_detail,officer_name,created_by,fellowship_attending,church_attending,spirituality_notes,welfare_food,welfare_health,welfare_finance,welfare_notes,current_gp,cgpa,academics_notes,created_at',
        sort: '-contact_date,-created_at',
        limit: 200,
      },
    },
  )
  return {
    data: {
      student_id: String(student.id),
      logs: (res.data ?? []).map((row) => ({ ...row, id: String(row.id) })),
    },
  }
})
