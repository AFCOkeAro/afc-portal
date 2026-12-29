import { z } from 'zod'
import {
  GROUP_ANNOUNCEMENT_TEMPLATE_KEYS,
  groupAnnouncementTemplate,
  renderGroupAnnouncement,
  toProperName,
} from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import {
  getPortalScope,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import { getVisibleDepartment } from '../../../utils/department-purse'
import {
  buildDepartmentRecipients,
  canManageDepartmentAnnouncements,
  loadDepartmentMemberPeople,
} from '../../../utils/department-engagement'
import {
  notifyTelegramDepartmentLeaders,
  telegramPortalLink,
} from '../../../utils/telegram-notify'

const schema = z.object({
  template_key: z.enum(GROUP_ANNOUNCEMENT_TEMPLATE_KEYS),
  title: z.string().trim().max(200).optional().nullable(),
  body: z.string().trim().min(1, 'Write the announcement message').max(4000),
  details: z.string().trim().max(2000).optional().nullable(),
  channel: z.enum(['whatsapp', 'sms']).default('whatsapp'),
  audience: z.enum(['members', 'leadership']).default('members'),
})

/** POST /api/departments/:id/announcements — prepare a group announcement with WhatsApp links. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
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
    const allowed = await canManageDepartmentAnnouncements(
      event,
      scope,
      token,
      departmentId,
    )
    if (!allowed) {
      throw createError({
        statusCode: 403,
        statusMessage:
          'Only department/group leaders or staff with department edit access can send announcements',
        data: { code: 'forbidden' },
      })
    }
    const parsed = schema.safeParse(await readBody(event))
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data
    const template = groupAnnouncementTemplate(form.template_key)
    const departmentName = toProperName(department.name)
    const storedBody = renderGroupAnnouncement(form.body, {
      group_name: departmentName,
      details: form.details ?? '',
      church_name: 'Apostolic Faith Church, Oke Aro',
    })
    const members = await loadDepartmentMemberPeople(event, token, departmentId)
    const { recipients, missing_phone_count } = buildDepartmentRecipients(
      members,
      storedBody,
      { audience: form.audience },
    )
    const now = new Date().toISOString()
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/department_announcements',
      {
        method: 'POST',
        accessToken: token,
        body: {
          department: departmentId,
          template_key: form.template_key,
          title: form.title?.trim() || template?.title || 'Group announcement',
          body: storedBody,
          channel: form.channel,
          audience: form.audience,
          status: 'prepared',
          recipient_count: recipients.filter((recipient) => recipient.whatsapp_url)
            .length,
          created_by: scope.session.user.id,
          created_at: now,
          updated_at: now,
        },
      },
    )
    void notifyTelegramDepartmentLeaders(event, {
      departmentIds: [departmentId],
      text: [
        `📣 New announcement for ${departmentName}`,
        String(created.data.title ?? template?.title ?? 'Group announcement'),
        storedBody.slice(0, 600),
        `Open: ${telegramPortalLink(event, `/departments/${departmentId}`)}`,
      ].join('\n'),
    }).catch(() => undefined)
    return {
      data: {
        ...created.data,
        id: String(created.data.id),
        department_name: departmentName,
        recipients,
        missing_phone_count,
        ready_count: recipients.filter((recipient) => recipient.whatsapp_url).length,
      },
      meta: { member_count: members.length },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_store', '0213')
  }
})
