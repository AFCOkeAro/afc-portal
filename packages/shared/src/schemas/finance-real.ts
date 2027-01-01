/**
 * Real finance module contracts (batch 80).
 *
 * The chart/section wording comes from the Treasury workbooks; money values
 * stay decimal strings until the server computes totals. No rates or
 * thresholds live here — the WECA form reads the versioned `weca-2026-01`
 * rules row instead.
 */
import { z } from 'zod'
import { dateSchema, optionalNote, optionalText, uuidSchema } from './common'
import { monthSchema, requiredMoneySchema } from './weca'

export const FINANCE_SECTIONS = [
  'income',
  'intercompany',
  'capital',
  'programme',
  'recurrent',
  'remittance',
] as const

export type FinanceSection = (typeof FINANCE_SECTIONS)[number]

export const FINANCE_SECTION_LABELS: Record<FinanceSection, string> = {
  income: 'Cash inflow',
  intercompany: 'Inter-company',
  capital: 'Capital',
  programme: 'Programme',
  recurrent: 'Revenue / recurrent',
  remittance: 'Remittances',
}

export const FINANCE_QUARTERS = [1, 2, 3, 4] as const
export type FinanceQuarter = (typeof FINANCE_QUARTERS)[number]

export function financeQuarterLabel(quarter: FinanceQuarter): string {
  return `Q${quarter}`
}

/** Month numbers a quarter covers, derived arithmetically (1-based). */
export function financeQuarterMonths(quarter: FinanceQuarter): number[] {
  const start = (quarter - 1) * 3 + 1
  return [start, start + 1, start + 2]
}

/** Selected quarters expand to a sorted unique month-number list. */
export function financeQuarterSetMonths(quarters: readonly FinanceQuarter[]): number[] {
  const months = new Set<number>()
  for (const quarter of quarters) {
    for (const month of financeQuarterMonths(quarter)) months.add(month)
  }
  return [...months].sort((a, b) => a - b)
}

/**
 * Parse a `quarters=Q1,Q2` query parameter. Empty defaults to every quarter
 * in the review set (Q1–Q4, derived from FINANCE_QUARTERS). Invalid values
 * return null so the route refuses with a validation error.
 */
export function parseFinanceQuarters(raw: unknown): FinanceQuarter[] | null {
  if (raw === undefined || raw === null || raw === '') {
    return [...FINANCE_QUARTERS]
  }
  const values = (Array.isArray(raw) ? raw.join(',') : String(raw))
    .split(',')
    .map((part) => part.trim().toUpperCase())
    .filter(Boolean)
  if (values.length === 0) return [...FINANCE_QUARTERS]
  const seen = new Set<FinanceQuarter>()
  for (const value of values) {
    const match = /^Q?([1-4])$/.exec(value)
    if (!match) return null
    seen.add(Number(match[1]) as FinanceQuarter)
  }
  return [...seen].sort((a, b) => a - b)
}

const optionalDateInput = z
  .union([dateSchema, z.literal(''), z.null()])
  .optional()
  .transform((value) => (value === '' || value === null ? undefined : value))

const lineAmount = z.preprocess(
  (value) =>
    value === null || value === undefined || value === ''
      ? '0'
      : typeof value === 'number' && Number.isFinite(value)
        ? String(value)
        : value,
  requiredMoneySchema,
)

const booleanish = z.preprocess((value) => {
  if (value === 'false' || value === '0') return false
  if (value === 'true' || value === '1') return true
  return value
}, z.boolean())

export const FINANCE_PAYMENT_TYPES = [
  'mf',
  'intervention',
  'faith_city',
  'area',
  'savings',
  'project',
  'other',
] as const

export type FinancePaymentType = (typeof FINANCE_PAYMENT_TYPES)[number]

export const FINANCE_PAYMENT_LABELS: Record<FinancePaymentType, string> = {
  mf: 'Missionary Funds',
  intervention: 'Intervention',
  faith_city: 'Faith City',
  area: 'Area projects',
  savings: 'Savings fund',
  project: 'Project / other fund',
  other: 'Other',
}

export const financePaymentSchema = z.object({
  type: z.enum(FINANCE_PAYMENT_TYPES),
  /** Optional chart-of-accounts line paid; shown with its scope code in the UI. */
  account: uuidSchema.optional(),
  amount: requiredMoneySchema,
  teller: optionalText(120),
  bank: optionalText(120),
  paid_on: optionalDateInput,
  note: optionalText(240),
})

export type FinancePayment = z.infer<typeof financePaymentSchema>

export const financeInflowSchema = z.object({
  account: uuidSchema,
  bank_amount: lineAmount,
  cash_amount: lineAmount,
  note: optionalText(240),
})

export type FinanceInflow = z.infer<typeof financeInflowSchema>

export const financeWeeklyRemittanceFormSchema = z.object({
  branch: uuidSchema,
  period_month: monthSchema,
  week_no: z.coerce.number().int().min(1).max(5),
  week_date: optionalDateInput,
  bank_amount: lineAmount,
  cash_amount: lineAmount,
  tithes_offerings: requiredMoneySchema.optional(),
  no_entry: booleanish.default(false),
  inflows: z.array(financeInflowSchema).max(60).default([]),
  payments: z.array(financePaymentSchema).max(60).default([]),
  notes: optionalNote(),
  status: z.enum(['draft', 'submitted', 'confirmed']).default('draft'),
})

export const financeWeeklyRemittancePatchSchema =
  financeWeeklyRemittanceFormSchema.partial()

export type FinanceWeeklyRemittanceForm = z.infer<
  typeof financeWeeklyRemittanceFormSchema
>

export const financeStatementLineSchema = z.object({
  bank: lineAmount,
  cash: lineAmount,
})

export const financeBankAccountSchema = z.object({
  name: z.string().trim().min(1).max(120),
  bank: optionalText(120),
  account_number: optionalText(60),
  balance: lineAmount,
})

export const financeStatementFormSchema = z.object({
  scope_type: z.enum(['branch', 'area']),
  scope_id: uuidSchema,
  period_month: monthSchema,
  status: z.enum(['draft', 'submitted', 'confirmed']).default('draft'),
  lines: z.record(uuidSchema, financeStatementLineSchema).default({}),
  bank_accounts: z.array(financeBankAccountSchema).max(40).default([]),
  cash_in_hand: lineAmount,
  reconciliation: z.record(z.string(), z.unknown()).default({}),
  notes: optionalNote(),
})

export const financeStatementPatchSchema = financeStatementFormSchema.partial()

export type FinanceStatementForm = z.infer<typeof financeStatementFormSchema>

export const financeBudgetLineFormSchema = z.object({
  account: uuidSchema,
  amount: lineAmount,
  monthly_phasing: z.array(lineAmount).max(12).optional().default([]),
})

export const financeBudgetFormSchema = z.object({
  scope_type: z.enum(['branch', 'zone', 'area']),
  scope_id: uuidSchema,
  fiscal_year: z.coerce.number().int().min(2000).max(2100),
  status: z.enum(['draft', 'submitted', 'approved', 'locked']).default('draft'),
  notes: optionalNote(),
  lines: z.array(financeBudgetLineFormSchema).max(500).default([]),
})

export const financeBudgetPatchSchema = financeBudgetFormSchema.partial()

export type FinanceBudgetForm = z.infer<typeof financeBudgetFormSchema>

export const financeAccountFormSchema = z.object({
  sage_code: optionalText(40),
  qb_code: optionalText(40),
  name: z.string().trim().min(1).max(240),
  section: z.enum(FINANCE_SECTIONS),
  scope_level: z.enum(['branch', 'area', 'both']).default('both'),
  sort_order: z.coerce.number().int().min(0).max(99999).default(0),
  active: booleanish.default(true),
})

export const financeAccountPatchSchema = financeAccountFormSchema.partial()

/** Staff allowance schedule (Treasury workbook). Sensitive: area+ only. */
export const financeAllowanceFormSchema = z.object({
  region: z.string().trim().min(1).max(120).default('LAGOS'),
  area: z.string().trim().min(1).max(120),
  person: uuidSchema.nullish(),
  branch: uuidSchema.nullish(),
  name: z.string().trim().min(1).max(200),
  designation: z.string().trim().min(1).max(160),
  zone_branch: optionalText(160),
  basic_stipend: lineAmount,
  data_allowance: lineAmount,
  housekeep_allowance: lineAmount,
  vehicle_allowance: lineAmount,
  driver_allowance: lineAmount,
  fuel_allowance: lineAmount,
  newspaper_allowance: lineAmount,
  others_allowance: lineAmount,
  active: booleanish.default(true),
  notes: optionalNote(),
})

export const financeAllowancePatchSchema = financeAllowanceFormSchema.partial()

export type FinanceAllowanceForm = z.infer<typeof financeAllowanceFormSchema>

/** Expense captured on the expenses tab, grouped by chart account and month. */
export const financeExpenseFormSchema = z.object({
  scope_type: z.enum(['branch', 'area']).default('branch'),
  scope_id: uuidSchema,
  expense_date: dateSchema,
  account: uuidSchema,
  bank_amount: lineAmount,
  cash_amount: lineAmount,
  payee: optionalText(160),
  reference: optionalText(160),
  bank: optionalText(120),
  note: optionalNote(),
  status: z.enum(['draft', 'submitted', 'confirmed']).default('confirmed'),
})

export const financeExpensePatchSchema = financeExpenseFormSchema.partial()

export type FinanceExpenseForm = z.infer<typeof financeExpenseFormSchema>

/** Bank withdrawal (bank to cash) or cash lodgement (cash to bank). */
export const financeTransferFormSchema = z.object({
  scope_type: z.enum(['branch', 'area']).default('branch'),
  scope_id: uuidSchema,
  transfer_date: dateSchema,
  kind: z.enum(['bank_withdrawal', 'cash_lodgement']),
  amount: lineAmount,
  reference: optionalText(160),
  note: optionalNote(),
})

export const financeTransferPatchSchema = financeTransferFormSchema.partial()

export type FinanceTransferForm = z.infer<typeof financeTransferFormSchema>

export const financeBranchSettingSchema = z
  .object({
    branch: uuidSchema,
    pays_intervention: booleanish.optional(),
    opening_cash_balance: lineAmount.optional(),
  })
  .refine(
    (value) =>
      value.pays_intervention !== undefined || value.opening_cash_balance !== undefined,
    { message: 'Provide pays_intervention or opening_cash_balance' },
  )

export const financeWeeklyApprovalSchema = z.object({
  approval_status: z.enum(['approved', 'rejected']),
  late_reason: optionalText(240),
})
