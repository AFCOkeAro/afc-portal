import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import { adminFetch, asRecord, sumNumbers } from './finance-templates'
import { moneyNumber, roundMoney } from './finance-real'
import {
  canApproveLateWeek,
  isFutureDate,
  isLateWeekDate,
  sundayDatesInMonth,
  weekSundayForMonth,
} from './finance-summary'

export interface CashWorksheetInflowInput {
  account: string
  bank_amount: number
  cash_amount: number
  note?: string | null
}

export interface PreparedWorksheetInflow {
  account: string
  bank: number
  cash: number
  note: string | null
}

export interface WorksheetWeekSyncInput {
  branch: string
  periodMonth: string
  weekNo: number
  weekDate: string
  denominationTotal: number
  otherContributionsTotal: number
  otherInflowsTotal: number
  /** Weekly Tithes & Offering bank amount (merged weekly capture). */
  bankAmount?: number
  /** No Tithes & Offering this week (still counts as a reported week). */
  noEntry?: boolean
  /** Weekly remittance note (merged capture). */
  notes?: string | null
}

export interface WorksheetWeekSyncResult {
  weekly_sync: 'created' | 'updated' | 'confirmed_locked' | 'future_skipped'
  weekly_id: string | null
  weekly_bank: number
  weekly_cash: number
  weekly_total: number
  week_date: string
  week_count: number
  other_contributions_total: number
  other_inflows_total: number
}

export function cashWorksheetWeekCount(month: string): number {
  return sundayDatesInMonth(month).length
}

function normalAccountName(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

/** Active branch income accounts that may carry other cash/savings inflows. */
export async function loadWorksheetIncomeAccounts(
  event: H3Event,
): Promise<Array<Record<string, unknown>>> {
  const res = await adminFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/finance_accounts',
    {
      query: {
        filter: {
          _and: [
            { active: { _eq: true } },
            { section: { _eq: 'income' } },
            { scope_level: { _in: ['branch', 'both'] } },
          ],
        },
        fields: 'id,name,sage_code,qb_code,scope_level',
        limit: -1,
      },
    },
  )
  return (res.data ?? []).filter((account) => {
    const name = normalAccountName(account.name)
    return (
      !name.includes('tithes & offering') &&
      !name.includes('bank withdrawal') &&
      !name.includes('cash lodgement')
    )
  })
}

function findOtherContributionsAccount(
  accounts: Array<Record<string, unknown>>,
): string | null {
  const match = accounts.find(
    (account) =>
      normalAccountName(account.name) === 'other contributions' ||
      String(account.qb_code ?? '') === '5011402',
  )
  return match ? String(match.id) : null
}

/**
 * Validate the worksheet extra inflows and merge the Analysis of Other
 * Contributions total onto 802008-BR · Other Contributions.
 */
export async function prepareWorksheetInflows(
  event: H3Event,
  otherContributions: Record<string, unknown>,
  otherInflows: CashWorksheetInflowInput[],
): Promise<PreparedWorksheetInflow[]> {
  const accounts = await loadWorksheetIncomeAccounts(event)
  const allowed = new Map(accounts.map((account) => [String(account.id), account]))
  const byAccount = new Map<string, PreparedWorksheetInflow>()
  const merge = (
    account: string,
    bank: number,
    cash: number,
    note: string | null,
  ): void => {
    const current = byAccount.get(account) ?? {
      account,
      bank: 0,
      cash: 0,
      note: null,
    }
    current.bank = roundMoney(current.bank + bank)
    current.cash = roundMoney(current.cash + cash)
    if (note) current.note = current.note ? `${current.note} · ${note}` : note
    byAccount.set(account, current)
  }

  const otherTotal = sumNumbers(Object.values(otherContributions))
  if (otherTotal > 0) {
    const otherAccount = findOtherContributionsAccount(accounts)
    if (otherAccount) {
      merge(
        otherAccount,
        0,
        otherTotal,
        'Daily cash worksheet: analysis of other contributions',
      )
    }
  }

  for (const inflow of otherInflows) {
    const account = allowed.get(inflow.account)
    if (!account && inflow.bank_amount + inflow.cash_amount > 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose an active branch income account for other inflows',
        data: { code: 'account_invalid', account: inflow.account },
      })
    }
    if (!account) continue
    merge(
      inflow.account,
      roundMoney(Math.max(0, moneyNumber(inflow.bank_amount))),
      roundMoney(Math.max(0, moneyNumber(inflow.cash_amount))),
      inflow.note?.trim() || 'Daily cash worksheet: other income / cash inflow',
    )
  }
  return [...byAccount.values()].filter((row) => row.bank > 0 || row.cash > 0)
}

/**
 * Save the daily cash worksheet's effect into the matching weekly remittance
 * row and finance_inflows. The worksheet is the source for Tithes & Offering
 * cash and other inflows; an existing bank amount on the weekly row is kept.
 */
export async function syncWorksheetToWeeklyRemittance(
  event: H3Event,
  scope: PortalScope,
  input: WorksheetWeekSyncInput,
  inflows: PreparedWorksheetInflow[],
): Promise<WorksheetWeekSyncResult> {
  const yearMonthFirst = `${input.periodMonth}-01`
  const weekDate = input.weekDate || weekSundayForMonth(input.periodMonth, input.weekNo)
  const weekCount = cashWorksheetWeekCount(input.periodMonth)
  const base = {
    weekly_id: null as string | null,
    weekly_bank: 0,
    weekly_cash: 0,
    weekly_total: 0,
    week_date: weekDate,
    week_count: weekCount,
    other_contributions_total: input.otherContributionsTotal,
    other_inflows_total: input.otherInflowsTotal,
  }
  if (isFutureDate(weekDate)) {
    return { ...base, weekly_sync: 'future_skipped' }
  }
  const existingRes = await adminFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/finance_weekly_remittances',
    {
      query: {
        filter: {
          _and: [
            { branch: { _eq: input.branch } },
            { period_month: { _eq: yearMonthFirst } },
            { week_no: { _eq: input.weekNo } },
          ],
        },
        fields:
          'id,branch,period_month,week_no,week_date,bank_amount,cash_amount,tithes_offerings,no_entry,status',
        limit: 1,
      },
    },
  )
  const existing = existingRes.data?.[0]
  if (existing && String(existing.status) === 'confirmed') {
    return { ...base, weekly_id: String(existing.id), weekly_sync: 'confirmed_locked' }
  }
  const now = new Date().toISOString()
  const noEntry = input.noEntry === true
  const lateRequired = isLateWeekDate(weekDate)
  const approver = canApproveLateWeek(scope)
  const approvalStatus = lateRequired
    ? approver
      ? 'approved'
      : 'pending'
    : 'not_required'
  const approvalFields = lateRequired
    ? {
        late_approval_required: true,
        approval_status: approvalStatus,
        ...(approvalStatus === 'approved'
          ? { approved_by: scope.session.user.id, approved_at: now }
          : { approved_by: null, approved_at: null }),
      }
    : {
        late_approval_required: false,
        approval_status: 'not_required',
        approved_by: null,
        approved_at: null,
      }
  let weeklyId: string
  let weeklyBank: number
  let weeklyCash: number
  if (!existing) {
    const bank = noEntry ? 0 : roundMoney(Math.max(0, moneyNumber(input.bankAmount ?? 0)))
    const cash = noEntry ? 0 : roundMoney(Math.max(0, input.denominationTotal))
    const created = await adminFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/finance_weekly_remittances',
      {
        method: 'POST',
        body: {
          branch: input.branch,
          period_month: yearMonthFirst,
          week_no: input.weekNo,
          week_date: weekDate,
          bank_amount: bank.toFixed(2),
          cash_amount: cash.toFixed(2),
          tithes_offerings: roundMoney(bank + cash).toFixed(2),
          no_entry: noEntry,
          ...approvalFields,
          payments: [],
          notes: input.notes?.trim() || 'Auto-filled from Daily Cash Worksheet',
          status: 'draft',
          created_by: scope.session.user.id,
          created_at: now,
          updated_at: now,
        },
      },
    )
    weeklyId = String(created.data.id)
    weeklyBank = bank
    weeklyCash = cash
  } else {
    weeklyId = String(existing.id)
    const existingBank =
      existing.bank_amount !== undefined && existing.bank_amount !== null
        ? moneyNumber(existing.bank_amount)
        : moneyNumber(existing.tithes_offerings ?? 0)
    const bank = noEntry
      ? 0
      : roundMoney(
          Math.max(
            0,
            input.bankAmount !== undefined ? moneyNumber(input.bankAmount) : existingBank,
          ),
        )
    const cash = noEntry ? 0 : roundMoney(Math.max(0, input.denominationTotal))
    await adminFetch(
      event,
      `/items/finance_weekly_remittances/${encodeURIComponent(weeklyId)}`,
      {
        method: 'PATCH',
        body: {
          week_date: weekDate,
          bank_amount: bank.toFixed(2),
          cash_amount: cash.toFixed(2),
          tithes_offerings: roundMoney(bank + cash).toFixed(2),
          no_entry: noEntry,
          ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
          ...approvalFields,
          updated_at: now,
        },
      },
    )
    weeklyBank = bank
    weeklyCash = cash
  }

  const currentInflows = await adminFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/finance_inflows',
    {
      query: {
        filter: {
          _and: [
            { scope_type: { _eq: 'branch' } },
            { scope_id: { _eq: input.branch } },
            { period_month: { _eq: yearMonthFirst } },
            { week_no: { _eq: input.weekNo } },
          ],
        },
        fields: 'id',
        limit: -1,
      },
    },
  )
  for (const row of currentInflows.data ?? []) {
    await adminFetch(
      event,
      `/items/finance_inflows/${encodeURIComponent(String(row.id))}`,
      {
        method: 'DELETE',
      },
    )
  }
  for (const inflow of inflows) {
    await adminFetch(event, '/items/finance_inflows', {
      method: 'POST',
      body: {
        scope_type: 'branch',
        scope_id: input.branch,
        period_month: yearMonthFirst,
        entry_date: weekDate,
        week_no: input.weekNo,
        account: inflow.account,
        bank_amount: inflow.bank.toFixed(2),
        cash_amount: inflow.cash.toFixed(2),
        note: inflow.note,
        created_by: scope.session.user.id,
        created_at: now,
      },
    })
  }
  return {
    ...base,
    weekly_id: weeklyId,
    weekly_bank: weeklyBank,
    weekly_cash: weeklyCash,
    weekly_total: roundMoney(weeklyBank + weeklyCash),
    weekly_sync: existing ? 'updated' : 'created',
  }
}

export function worksheetOtherTotals(
  counts: Record<string, unknown>,
  others: Record<string, unknown>,
  denominations: readonly number[],
  categories: readonly string[],
): { denomination_total: number; other_contributions_total: number } {
  const denominationTotal = sumNumbers(
    denominations.map(
      (deno) => (Number(asRecord(counts)[String(deno)] ?? 0) || 0) * deno,
    ),
  )
  const otherTotal = sumNumbers(categories.map((key) => asRecord(others)[key]))
  return {
    denomination_total: denominationTotal,
    other_contributions_total: otherTotal,
  }
}
