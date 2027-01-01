import { financeBranchSettingSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { assertBudgetScopeTarget, roundMoney } from '../../../utils/finance-real'
import { canManageIntervention } from '../../../utils/finance-summary'

/** PATCH /api/finance/branch-settings — update intervention and opening cash. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const parsed = financeBranchSettingSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.pays_intervention !== undefined && !canManageIntervention(scope)) {
    throw createError({
      statusCode: 403,
      statusMessage:
        'Only an area admin or area treasurer can change the intervention branch setting',
      data: { code: 'intervention_area_only' },
    })
  }
  assertBudgetScopeTarget(scope, 'branch', form.branch, [])
  const existing = await listItems<{ branch: string }>(
    event,
    scope,
    'finance_branch_settings',
    { filter: { branch: { _eq: form.branch } }, fields: ['branch'], limit: 1 },
  )
  const row = existing.data[0]
  const payload: Record<string, unknown> = {
    updated_by: scope.session.user.id,
    updated_at: new Date().toISOString(),
  }
  if (form.pays_intervention !== undefined) {
    payload.pays_intervention = form.pays_intervention
  }
  if (form.opening_cash_balance !== undefined) {
    payload.opening_cash_balance = roundMoney(Number(form.opening_cash_balance))
  }
  const saved = row
    ? await updateItem<Record<string, unknown>>(
        event,
        scope,
        'finance_branch_settings',
        form.branch,
        payload,
      )
    : await createItem<Record<string, unknown>>(event, scope, 'finance_branch_settings', {
        branch: form.branch,
        ...payload,
      })
  return { data: { ...saved, branch: form.branch } }
})
