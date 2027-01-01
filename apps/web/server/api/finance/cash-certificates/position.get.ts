import type { H3Event } from 'h3'
import { z } from 'zod'
import type { PortalScope } from '../../../utils/portal'
import {
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
} from '../../../utils/portal'
import {
  assertBudgetScopeTarget,
  moneyNumber,
  roundMoney,
} from '../../../utils/finance-real'
import {
  computeAvailableFunds,
  dateKey,
  monthKey,
  weekSundayForMonth,
} from '../../../utils/finance-summary'

const querySchema = z.object({
  branch: z.string().uuid(),
  period_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  week_no: z.coerce.number().int().min(1).max(5),
  service_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal('')),
})

type QueryForm = z.infer<typeof querySchema>

function weeklyReceiptsForDate(
  weekly: Record<string, unknown> | undefined,
  serviceDate: string,
): { bank: number; cash: number } {
  if (!weekly || weekly.no_entry === true) return { bank: 0, cash: 0 }
  const weekDate = dateKey(weekly.week_date) || `${monthKey(weekly.period_month)}-01`
  if (weekDate > serviceDate) return { bank: 0, cash: 0 }
  const hasBank =
    weekly.bank_amount !== undefined &&
    weekly.bank_amount !== null &&
    String(weekly.bank_amount) !== ''
  const bank = hasBank
    ? moneyNumber(weekly.bank_amount)
    : moneyNumber(weekly.tithes_offerings ?? 0)
  return {
    bank: roundMoney(bank),
    cash: roundMoney(moneyNumber(weekly.cash_amount ?? 0)),
  }
}

function inflowReceiptsUpTo(
  rows: Array<Record<string, unknown>>,
  serviceDate: string,
): { bank: number; cash: number } {
  let bank = 0
  let cash = 0
  for (const row of rows) {
    const rowDate = dateKey(row.entry_date) || `${monthKey(row.period_month)}-01`
    if (rowDate > serviceDate) continue
    bank = roundMoney(bank + moneyNumber(row.bank_amount))
    cash = roundMoney(cash + moneyNumber(row.cash_amount))
  }
  return { bank, cash }
}

async function loadSavedWeekReceipts(
  event: H3Event,
  scope: PortalScope,
  form: QueryForm,
  serviceDate: string,
): Promise<{ bank: number; cash: number }> {
  const [weeklyRes, inflowsRes] = await Promise.all([
    listItems<Record<string, unknown>>(event, scope, 'finance_weekly_remittances', {
      filter: {
        _and: [
          { branch: { _eq: form.branch } },
          { period_month: { _eq: `${form.period_month}-01` } },
          { week_no: { _eq: form.week_no } },
        ],
      },
      fields: [
        'id',
        'period_month',
        'week_date',
        'bank_amount',
        'cash_amount',
        'tithes_offerings',
        'no_entry',
      ],
      limit: 1,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    listItems<Record<string, unknown>>(event, scope, 'finance_inflows', {
      filter: {
        _and: [
          { scope_type: { _eq: 'branch' } },
          { scope_id: { _eq: form.branch } },
          { period_month: { _eq: `${form.period_month}-01` } },
          { week_no: { _eq: form.week_no } },
        ],
      },
      fields: ['id', 'entry_date', 'period_month', 'bank_amount', 'cash_amount'],
      limit: -1,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
  ])
  const weekly = weeklyReceiptsForDate(weeklyRes.data[0], serviceDate)
  const inflows = inflowReceiptsUpTo(inflowsRes.data ?? [], serviceDate)
  return {
    bank: roundMoney(weekly.bank + inflows.bank),
    cash: roundMoney(weekly.cash + inflows.cash),
  }
}

/**
 * GET /api/finance/cash-certificates/position — suggested certificate balances.
 *
 * Bank Balance and Cash Available Before Bank are suggested from the branch's
 * configured bank accounts + ledger activity. The current week's already-saved
 * receipts are removed from the base, so the client can add the live worksheet
 * receipts without double-counting while still including earlier weeks and
 * same-day expenses/transfers.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertBudgetScopeTarget(scope, 'branch', form.branch, [])
  const serviceDate =
    form.service_date || weekSundayForMonth(form.period_month, form.week_no)

  const [funds, accountsRes, saved] = await Promise.all([
    computeAvailableFunds(event, scope, 'branch', form.branch, serviceDate),
    listItems<Record<string, unknown>>(event, scope, 'finance_bank_accounts', {
      filter: {
        _and: [
          { scope_type: { _eq: 'branch' } },
          { scope_id: { _eq: form.branch } },
          { active: { _eq: true } },
        ],
      },
      fields: ['id', 'opening_balance'],
      limit: -1,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    loadSavedWeekReceipts(event, scope, form, serviceDate),
  ])
  const accounts = accountsRes.data ?? []

  return {
    data: {
      branch: form.branch,
      period_month: form.period_month,
      week_no: form.week_no,
      service_date: serviceDate,
      bank_accounts_configured: accounts.length > 0,
      bank_account_count: accounts.length,
      bank_opening_total: roundMoney(
        accounts.reduce(
          (total, account) => total + moneyNumber(account.opening_balance),
          0,
        ),
      ),
      available_bank: roundMoney(funds.bank),
      available_cash: roundMoney(funds.cash),
      saved_bank_receipts: saved.bank,
      saved_cash_receipts: saved.cash,
      prior_bank: roundMoney(funds.bank - saved.bank),
      prior_cash: roundMoney(funds.cash - saved.cash),
    },
  }
})
