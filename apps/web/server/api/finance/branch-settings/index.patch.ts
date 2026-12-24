import { financeBranchSettingSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'

/** PATCH /api/finance/branch-settings — toggle a branch's intervention fund. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branch_financial_records', 'update')
  const parsed = financeBranchSettingSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertBudgetScopeTarget(scope, 'branch', form.branch, [])
  const existing = await listItems<{ branch: string }>(
    event,
    scope,
    'finance_branch_settings',
    { filter: { branch: { _eq: form.branch } }, fields: ['branch'], limit: 1 },
  )
  const row = existing.data[0]
  const payload = {
    pays_intervention: form.pays_intervention,
    updated_by: scope.session.user.id,
    updated_at: new Date().toISOString(),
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
