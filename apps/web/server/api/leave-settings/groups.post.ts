import { leaveGroupRuleFormSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
} from '../../utils/portal'
import { syncLeaveBalances, upsertLeaveGroupRule } from '../../utils/leave-settings'

/**
 * POST /api/leave-settings/groups — set a department leave duration and
 * auto-create/update balances for that department's active members.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leave_balances', 'create')
  const parsed = leaveGroupRuleFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  await findScopedItem(event, scope, 'departments', form.department, {
    fields: ['id'],
  })
  const rule = await upsertLeaveGroupRule(event, {
    department: form.department,
    allowanceDays: form.allowance_days,
    userId: scope.session.user.id,
  })
  const synced = await syncLeaveBalances(event, scope, form.year, {
    department: form.department,
    userId: scope.session.user.id,
  })
  return { data: { rule, year: form.year, synced } }
})
