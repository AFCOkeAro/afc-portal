import { can, getPortalScope, listItems, requireCan } from '../../utils/portal'
import { readLeavePolicy } from '../../utils/leave-settings'

/** GET /api/leave-settings — global leave duration + department group rules. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leave_balances', 'read')
  const policy = await readLeavePolicy(event)
  const departmentIds = [...new Set(policy.rules.map((rule) => rule.department))]
  const names = new Map<string, string>()
  if (departmentIds.length > 0 && can(scope, 'departments', 'read')) {
    const rows = await listItems<Record<string, unknown>>(event, scope, 'departments', {
      filter: { id: { _in: departmentIds } },
      fields: ['id', 'name'],
      limit: departmentIds.length,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const row of rows.data) names.set(String(row.id), String(row.name ?? ''))
  }
  return {
    data: {
      default_days: policy.default_days,
      rules: policy.rules.map((rule) => ({
        ...rule,
        department_name: names.get(rule.department) ?? null,
      })),
    },
  }
})
