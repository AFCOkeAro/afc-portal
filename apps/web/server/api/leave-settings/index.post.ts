import { leaveSettingsFormSchema } from '@afc/shared'
import { getPortalScope, requireCan, throwValidation } from '../../utils/portal'
import { syncLeaveBalances, upsertLeaveSettings } from '../../utils/leave-settings'

/**
 * POST /api/leave-settings — save global leave duration and auto-create/update
 * leave balances for all active people in scope for the chosen year.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leave_balances', 'create')
  const parsed = leaveSettingsFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  await upsertLeaveSettings(event, form.default_days, scope.session.user.id)
  const synced = await syncLeaveBalances(event, scope, form.year, {
    userId: scope.session.user.id,
  })
  return {
    data: {
      default_days: form.default_days,
      year: form.year,
      synced,
    },
  }
})
