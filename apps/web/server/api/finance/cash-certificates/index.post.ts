import { z } from 'zod'
import { getPortalScope, requireCan, throwValidation } from '../../../utils/portal'
import { assertBudgetScopeTarget, roundMoney } from '../../../utils/finance-real'
import {
  CASH_CERT_DENOMINATIONS,
  CASH_CERT_OTHER_CATEGORIES,
  adminFetch,
  sumNumbers,
} from '../../../utils/finance-templates'
import { weekSundayForMonth } from '../../../utils/finance-summary'
import {
  cashWorksheetWeekCount,
  prepareWorksheetInflows,
  syncWorksheetToWeeklyRemittance,
  worksheetOtherTotals,
} from '../../../utils/finance-cash'

const inflowSchema = z.object({
  account: z.string().uuid(),
  bank_amount: z.coerce.number().min(0).default(0),
  cash_amount: z.coerce.number().min(0).default(0),
  note: z.string().trim().max(300).optional().nullable(),
})

const schema = z.object({
  branch: z.string().uuid(),
  period_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  week_no: z.coerce.number().int().min(1).max(5),
  service_date: z.string().nullable().optional(),
  denomination_counts: z.record(z.string(), z.coerce.number().min(0)).default({}),
  other_contributions: z.record(z.string(), z.coerce.number().min(0)).default({}),
  other_inflows: z.array(inflowSchema).max(60).default([]),
  bank_amount: z.coerce.number().min(0).optional(),
  no_entry: z.boolean().default(false),
  notes: z.string().trim().max(500).optional().nullable(),
  cash_before_bank: z.coerce.number().min(0).default(0),
  bank_balance: z.coerce.number().min(0).default(0),
  prepared_by_name: z.string().trim().max(160).optional(),
  treasurer_name: z.string().trim().max(160).optional(),
  witness_name: z.string().trim().max(160).optional(),
})

/** POST /api/finance/cash-certificates — save worksheet and auto-fill the week row. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertBudgetScopeTarget(scope, 'branch', form.branch, [])
  const weekCount = cashWorksheetWeekCount(form.period_month)
  if (form.week_no > weekCount) {
    throw createError({
      statusCode: 422,
      statusMessage: `This month has ${weekCount} Sundays, so week ${form.week_no} does not exist`,
      data: { code: 'week_out_of_month', week_count: weekCount },
    })
  }
  const totals = worksheetOtherTotals(
    form.denomination_counts,
    form.other_contributions,
    CASH_CERT_DENOMINATIONS,
    CASH_CERT_OTHER_CATEGORIES,
  )
  const bankAmount = roundMoney(Math.max(0, Number(form.bank_amount ?? 0) || 0))
  if (form.no_entry && (bankAmount > 0 || totals.denomination_total > 0)) {
    throw createError({
      statusCode: 422,
      statusMessage:
        'A no-entry week cannot carry Tithes & Offering amounts — clear them first',
      data: { code: 'no_entry_amount' },
    })
  }
  const preparedInflows = await prepareWorksheetInflows(
    event,
    form.other_contributions,
    form.other_inflows,
  )
  const otherInflowsTotal = sumNumbers(
    form.other_inflows.map((row) => row.bank_amount + row.cash_amount),
  )
  const existing = await adminFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/finance_weekly_cash_certificates',
    {
      query: {
        filter: {
          _and: [
            { branch: { _eq: form.branch } },
            { period_month: { _eq: form.period_month } },
            { week_no: { _eq: form.week_no } },
          ],
        },
        fields: 'id',
        limit: 1,
      },
    },
  )
  const payload = {
    branch: form.branch,
    period_month: form.period_month,
    week_no: form.week_no,
    service_date: form.service_date || null,
    denomination_counts: form.denomination_counts,
    other_contributions: form.other_contributions,
    other_inflows: form.other_inflows.map((row) => ({
      account: row.account,
      bank_amount: row.bank_amount,
      cash_amount: row.cash_amount,
      note: row.note ?? null,
    })),
    bank_amount: bankAmount,
    no_entry: form.no_entry,
    notes: form.notes?.trim() || null,
    cash_before_bank: form.cash_before_bank,
    bank_balance: form.bank_balance,
    total_cash: sumNumbers([form.cash_before_bank, form.bank_balance]),
    prepared_by_name: form.prepared_by_name || null,
    treasurer_name: form.treasurer_name || null,
    witness_name: form.witness_name || null,
    updated_by: scope.session.user.id,
    updated_at: new Date().toISOString(),
  }
  const id = existing.data[0]?.id
  const saved = id
    ? await adminFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/finance_weekly_cash_certificates/${id}`,
        { method: 'PATCH', body: payload },
      )
    : await adminFetch<{ data: Record<string, unknown> }>(
        event,
        '/items/finance_weekly_cash_certificates',
        {
          method: 'POST',
          body: {
            ...payload,
            created_by: scope.session.user.id,
            created_at: new Date().toISOString(),
          },
        },
      )
  const weekDate =
    form.service_date || weekSundayForMonth(form.period_month, form.week_no)
  const sync = await syncWorksheetToWeeklyRemittance(
    event,
    scope,
    {
      branch: form.branch,
      periodMonth: form.period_month,
      weekNo: form.week_no,
      weekDate,
      denominationTotal: totals.denomination_total,
      otherContributionsTotal: totals.other_contributions_total,
      otherInflowsTotal,
      bankAmount,
      noEntry: form.no_entry,
      notes: form.notes,
    },
    preparedInflows,
  )
  return {
    data: { ...saved.data, id: String(saved.data.id) },
    meta: {
      week_count: weekCount,
      denomination_total: totals.denomination_total,
      other_contributions_total: totals.other_contributions_total,
      other_inflows_total: otherInflowsTotal,
      weekly_sync: sync,
    },
  }
})
