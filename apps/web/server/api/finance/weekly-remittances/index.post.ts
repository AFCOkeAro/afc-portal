import { financeWeeklyRemittanceFormSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
  requireCan,
  resolveBranch,
  throwValidation,
} from '../../../utils/portal'

/** POST /api/finance/weekly-remittances — capture one week's remittance. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branch_financial_records', 'create')
  const parsed = financeWeeklyRemittanceFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const branch = resolveBranch(scope, form.branch)
  if (!branch) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A branch is required',
      data: { code: 'branch_required' },
    })
  }
  const existing = await listItems<{ id: string }>(
    event,
    scope,
    'finance_weekly_remittances',
    {
      filter: {
        _and: [
          { branch: { _eq: branch } },
          { period_month: { _eq: form.period_month } },
          { week_no: { _eq: form.week_no } },
        ],
      },
      fields: ['id'],
      limit: 1,
    },
  )
  if (existing.data[0]) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That branch already has a remittance captured for this week',
      data: { code: 'week_exists', id: String(existing.data[0].id) },
    })
  }
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_weekly_remittances',
    {
      branch,
      period_month: form.period_month,
      week_no: form.week_no,
      week_date: form.week_date ?? null,
      tithes_offerings: form.tithes_offerings,
      payments: form.payments,
      notes: form.notes ?? null,
      status: 'draft',
      created_by: scope.session.user.id,
    },
  )
  return { data: { ...created, id: String(created.id) } }
})
