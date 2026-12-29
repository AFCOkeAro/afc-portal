import { toProperName } from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import {
  getPortalScope,
  requireCan,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
} from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import { getVisibleDepartment } from '../../../utils/department-purse'
import {
  buildDepartmentRecipients,
  loadDepartmentMemberPeople,
} from '../../../utils/department-engagement'

/** GET /api/departments/:id/announcements — prepared group/department announcements + WhatsApp links. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'read')
  const departmentId = String(getRouterParam(event, 'id') ?? '')
  requirePositionalDepartmentModule(scope, departmentId, 'announcements')
  const token = await initiativeToken(event)
  try {
    const department = await getVisibleDepartment(event, scope, token, departmentId)
    if (!department) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That group or department was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    const rowsRes = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/department_announcements',
      {
        accessToken: token,
        query: {
          filter: { department: { _eq: departmentId } },
          fields: '*',
          sort: '-created_at',
          limit: 30,
        },
      },
    )
    const members = await loadDepartmentMemberPeople(event, token, departmentId)
    const data = (rowsRes.data ?? []).map((row) => {
      const audience = row.audience === 'leadership' ? 'leadership' : 'members'
      const { recipients, missing_phone_count } = buildDepartmentRecipients(
        members,
        String(row.body ?? ''),
        { audience },
      )
      return {
        ...row,
        id: String(row.id),
        department_name: toProperName(department.name),
        recipients,
        missing_phone_count,
        ready_count: recipients.filter((recipient) => recipient.whatsapp_url).length,
      }
    })
    return {
      data,
      meta: {
        department: {
          id: department.id,
          name: toProperName(department.name),
          department_type: department.department_type,
        },
        member_count: members.length,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_store', '0213')
  }
})
