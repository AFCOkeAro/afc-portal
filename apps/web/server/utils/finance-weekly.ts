import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import { createItem, deleteItem, listItems } from './portal'
import { moneyNumber, roundMoney } from './finance-real'

export interface InflowInput {
  account: string
  bank_amount: unknown
  cash_amount: unknown
  note?: string | null
}

export interface ValidatedInflow {
  account: string
  bank: number
  cash: number
  note: string | null
}

export async function validateInflowAccounts(
  event: H3Event,
  scope: PortalScope,
  branchScope: 'branch' | 'area',
  inflows: InflowInput[],
): Promise<ValidatedInflow[]> {
  if (inflows.length === 0) return []
  const accounts = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_accounts',
    {
      filter: {
        _and: [
          { active: { _eq: true } },
          { section: { _eq: 'income' } },
          { scope_level: { _in: [branchScope, 'both'] } },
        ],
      },
      fields: ['id', 'name', 'scope_level'],
      limit: -1,
    },
  )
  const allowed = new Map(
    accounts.data
      .filter((account) => {
        const name = String(account.name ?? '')
          .trim()
          .toLowerCase()
        return (
          !name.includes('tithes & offering') &&
          !name.includes('bank withdrawal') &&
          !name.includes('cash lodgement')
        )
      })
      .map((account) => [String(account.id), account]),
  )
  const seen = new Set<string>()
  return inflows.map((inflow) => {
    const account = allowed.get(inflow.account)
    if (!account) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose an active income chart account for other cash inflows',
        data: { code: 'account_invalid', account: inflow.account },
      })
    }
    if (seen.has(inflow.account)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Each other cash inflow account can appear once per week',
        data: { code: 'account_duplicate', account: inflow.account },
      })
    }
    seen.add(inflow.account)
    return {
      account: inflow.account,
      bank: roundMoney(Math.max(0, moneyNumber(inflow.bank_amount))),
      cash: roundMoney(Math.max(0, moneyNumber(inflow.cash_amount))),
      note: inflow.note ?? null,
    }
  })
}

export async function replaceWeeklyInflows(
  event: H3Event,
  scope: PortalScope,
  key: { branch: string; period_month: string; week_no: number; week_date: string },
  inflows: ValidatedInflow[],
): Promise<string[]> {
  const existing = await listItems<{ id: string }>(event, scope, 'finance_inflows', {
    filter: {
      _and: [
        { scope_type: { _eq: 'branch' } },
        { scope_id: { _eq: key.branch } },
        { period_month: { _eq: key.period_month } },
        { week_no: { _eq: key.week_no } },
      ],
    },
    fields: ['id'],
    limit: -1,
  })
  for (const row of existing.data) {
    await deleteItem(event, scope, 'finance_inflows', String(row.id))
  }
  const ids: string[] = []
  for (const inflow of inflows) {
    if (inflow.bank === 0 && inflow.cash === 0) continue
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'finance_inflows',
      {
        scope_type: 'branch',
        scope_id: key.branch,
        period_month: key.period_month,
        entry_date: key.week_date,
        week_no: key.week_no,
        account: inflow.account,
        bank_amount: inflow.bank.toFixed(2),
        cash_amount: inflow.cash.toFixed(2),
        note: inflow.note,
        created_by: scope.session.user.id,
      },
    )
    ids.push(String(created.id))
  }
  return ids
}
