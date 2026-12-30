/**
 * Per-event expenses (AFC-801, parent AFC-756).
 *
 * A form sends what the recorder typed, which is not the row: the amount
 * arrives as a decimal string (Postgres `numeric(12,2)` is not a float),
 * `spent_on` as a `YYYY-MM-DD` date, and branch/zone/recorded_by are
 * server-stamped from the parent event and the session -- never
 * client-sent. The category enum and the other-label pairing mirror the
 * 0044 CHECKs; the route rejects what the database would reject, with a
 * 400 that names the field instead of a 503.
 */
import { z } from 'zod'
import { dateSchema, optionalNote, optionalText, uuidSchema } from './common'
import { requiredMoneySchema } from './weca'

/** Seed keys for expense_categories (AFC-825: the register, seeded by
 * 0045, is the authority; the route rejects unknown keys. Kept for the
 * form fallback when the categories endpoint is unreachable). */
export const EXPENSE_CATEGORIES = [
  'venue',
  'feeding',
  'transport',
  'publicity',
  'honorarium',
  'equipment',
  'welfare',
  'resources',
  'admin_secretariat',
  'other',
] as const

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

/** events.currency precedent (NGN/USD/GBP); the 0044 default is NGN. */
const EXPENSE_CURRENCIES = ['NGN', 'USD', 'GBP'] as const

/** Where the money came from (0138, widened 0169 so income and spend
 *  share one source vocabulary and per-source balances fold directly). */
export const EXPENSE_FUNDING_SOURCES = [
  'parent_church',
  'youth_group',
  'individual',
  'offering',
  'registration_fees',
  'departmental_return',
  'other',
] as const

export type ExpenseFundingSource = (typeof EXPENSE_FUNDING_SOURCES)[number]

export const EXPENSE_FUNDING_SOURCE_LABELS: Record<ExpenseFundingSource, string> = {
  parent_church: 'Parent church',
  youth_group: 'Youth Department',
  individual: 'Individual',
  offering: 'Offering',
  registration_fees: 'Registration fees',
  departmental_return: 'Departmental return',
  other: 'Other',
}

export const expenseFormSchema = z
  .object({
    // AFC-825: register-backed (expense_categories). The route verifies
    // the key exists and names unknown_category otherwise; the enum is
    // gone on purpose so admin-added categories validate.
    category: z.string().trim().min(1).max(60),
    category_other_label: optionalText(120),
    amount: requiredMoneySchema,
    currency: z.enum(EXPENSE_CURRENCIES).default('NGN'),
    funding_source: z.enum(EXPENSE_FUNDING_SOURCES).default('parent_church'),
    /** 0170: optional fund allocation this spend draws against. */
    allocation_id: uuidSchema.nullable().optional(),
    spent_on: dateSchema,
    receipt: uuidSchema.optional(),
    notes: optionalNote(),
    transaction_by_name: optionalText(160),
  })
  .superRefine((form, ctx) => {
    if (form.category === 'other') {
      if (!form.category_other_label || form.category_other_label.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['category_other_label'],
          message: 'Describe the expense when the category is Other',
        })
      }
    } else if (form.category_other_label !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['category_other_label'],
        message: 'Only Other expenses carry a description',
      })
    }
  })

export type ExpenseForm = z.infer<typeof expenseFormSchema>
export type ExpenseFormInput = z.input<typeof expenseFormSchema>

/** Partial-edit helper: leave untouched when omitted, clear to NULL when the
 *  client sends null or an empty string, otherwise store the trimmed text. */
function editText(max = 255) {
  return z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined
      return value === null || value === '' ? null : value
    })
}

function editUuid() {
  return z
    .union([uuidSchema, z.literal(''), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined
      return value === null || value === '' ? null : value
    })
}

/** Editing an existing expense (Dec 2026): every operational column can be
 *  corrected — group, label, amount, currency, funding source, allocation,
 *  spent date, notes, transaction person and receipt. Audit columns
 *  (event/branch/zone/recorded_by/created_at) stay write-once. */
export const expenseEditSchema = z
  .object({
    category: z.string().trim().min(1).max(60).optional(),
    category_other_label: editText(120),
    amount: requiredMoneySchema.optional(),
    currency: z.enum(EXPENSE_CURRENCIES).optional(),
    funding_source: z.enum(EXPENSE_FUNDING_SOURCES).optional(),
    allocation_id: editUuid(),
    spent_on: dateSchema.optional(),
    receipt: editUuid(),
    notes: editText(4000),
    transaction_by_name: editText(160),
  })
  .superRefine((form, ctx) => {
    if (form.category === undefined) {
      if (form.category_other_label !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['category_other_label'],
          message: 'Choose an expense group first',
        })
      }
      return
    }
    if (form.category === 'other') {
      if (!form.category_other_label || form.category_other_label.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['category_other_label'],
          message: 'Describe the expense when the category is Other',
        })
      }
    } else if (
      form.category_other_label !== undefined &&
      form.category_other_label !== null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['category_other_label'],
        message: 'Only Other expenses carry a description',
      })
    }
  })

export type ExpenseEdit = z.infer<typeof expenseEditSchema>

/**
 * Row payload for `event_expenses`. Scope (branch/zone) and attribution
 * (recorded_by) are stamped by the route, never taken from the form.
 */
export function toExpensePayload(
  form: ExpenseForm,
  scope: {
    branch: string | null
    zone: string | null
    recordedBy: string
    transactionByName?: string | null
  },
): Record<string, unknown> {
  return {
    category: form.category,
    category_other_label: form.category_other_label ?? null,
    amount: form.amount,
    currency: form.currency,
    funding_source: form.funding_source,
    allocation_id: form.allocation_id ?? null,
    spent_on: form.spent_on,
    receipt: form.receipt ?? null,
    notes: form.notes ?? null,
    transaction_by_name: scope.transactionByName ?? form.transaction_by_name ?? null,
    branch: scope.branch,
    zone: scope.zone,
    recorded_by: scope.recordedBy,
  }
}

/**
 * Per-event budget line (AFC-825). Latest row per (event, category) wins;
 * the route resolves that, so the form never edits — it only plans.
 */
export const budgetFormSchema = z.object({
  category_key: z.string().trim().min(1).max(60),
  amount: requiredMoneySchema,
  notes: optionalNote(),
})

export type BudgetForm = z.infer<typeof budgetFormSchema>

/** Row payload for `event_budgets`. Attribution is route-stamped. */
export function toBudgetPayload(
  form: BudgetForm,
  scope: { event: string; recordedBy: string },
): Record<string, unknown> {
  return {
    event: scope.event,
    category_key: form.category_key,
    amount: form.amount,
    notes: form.notes ?? null,
    recorded_by: scope.recordedBy,
  }
}

/** Positive money for income/settlement rows (expenses allow 0; money in
 *  or money retired must actually move). */
const positiveMoneySchema = requiredMoneySchema.refine(
  (value: string) => Number(value) > 0,
  'Amount must be greater than zero',
)

/**
 * Event income (0169): money received for the event, by source. The
 * 'other' pairing mirrors the expense category rule; branch/zone and
 * recorded_by are route-stamped, never client-sent.
 */
export const incomeFormSchema = z
  .object({
    source: z.enum(EXPENSE_FUNDING_SOURCES),
    source_other_label: optionalText(120),
    amount: positiveMoneySchema,
    currency: z.enum(EXPENSE_CURRENCIES).default('NGN'),
    received_on: dateSchema,
    reference: optionalText(120),
    notes: optionalNote(),
    transaction_by_name: optionalText(160),
    receipt: editUuid(),
  })
  .superRefine((form, ctx) => {
    if (form.source === 'other') {
      if (!form.source_other_label || form.source_other_label.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['source_other_label'],
          message: 'Describe the source when it is Other',
        })
      }
    } else if (form.source_other_label !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['source_other_label'],
        message: 'Only Other income carries a description',
      })
    }
  })

export type IncomeForm = z.infer<typeof incomeFormSchema>

export function toIncomePayload(
  form: IncomeForm,
  scope: {
    branch: string | null
    zone: string | null
    recordedBy: string
    transactionByName?: string | null
  },
): Record<string, unknown> {
  return {
    source: form.source,
    source_other_label: form.source_other_label ?? null,
    amount: form.amount,
    currency: form.currency,
    received_on: form.received_on,
    reference: form.reference ?? null,
    notes: form.notes ?? null,
    transaction_by_name: scope.transactionByName ?? form.transaction_by_name ?? null,
    receipt: form.receipt ?? null,
    branch: scope.branch,
    zone: scope.zone,
    recorded_by: scope.recordedBy,
  }
}

/** Where an excess goes back to (0169). Destinations are the funding
 *  sources the money came from, plus other (named in the label). */
export const SETTLEMENT_DESTINATIONS = [
  'parent_church',
  'youth_group',
  'individual',
  'other',
] as const

export type SettlementDestination = (typeof SETTLEMENT_DESTINATIONS)[number]

export const SETTLEMENT_DESTINATION_LABELS: Record<SettlementDestination, string> = {
  parent_church: 'Parent church',
  youth_group: 'Youth Department',
  individual: 'Individual',
  other: 'Other',
}

/**
 * Excess retirement (0169): record funds returned after the spend.
 * The destination label is always required — it names the account or
 * office the money went back to, which is the audit fact.
 */
export const settlementFormSchema = z.object({
  retired_to: z.enum(SETTLEMENT_DESTINATIONS),
  retired_to_label: z.string().trim().min(1, 'Name where the excess went').max(160),
  category_key: z
    .union([z.string().trim().min(1).max(60), z.literal(''), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined
      return value === null || value === '' ? null : value
    }),
  amount: positiveMoneySchema,
  currency: z.enum(EXPENSE_CURRENCIES).default('NGN'),
  retired_on: dateSchema,
  reference: optionalText(120),
  notes: optionalNote(),
  transaction_by_name: optionalText(160),
})

export type SettlementForm = z.infer<typeof settlementFormSchema>

export function toSettlementPayload(
  form: SettlementForm,
  scope: {
    branch: string | null
    zone: string | null
    recordedBy: string
    transactionByName?: string | null
  },
): Record<string, unknown> {
  return {
    retired_to: form.retired_to,
    retired_to_label: form.retired_to_label,
    category_key: form.category_key ?? null,
    amount: form.amount,
    currency: form.currency,
    retired_on: form.retired_on,
    reference: form.reference ?? null,
    notes: form.notes ?? null,
    transaction_by_name: scope.transactionByName ?? form.transaction_by_name ?? null,
    branch: scope.branch,
    zone: scope.zone,
    recorded_by: scope.recordedBy,
  }
}

/**
 * Departmental return (Dec 2026): excess returned by a department after a
 * budgeted expense was already recorded. Tracked separately from income and
 * excess retirement; linked to the budget category it nets off.
 */
export const departmentalReturnFormSchema = z.object({
  department_label: z
    .string()
    .trim()
    .min(1, 'Name the department returning the funds')
    .max(160),
  category_key: z.string().trim().min(1, 'Pick a budget category').max(60),
  amount: positiveMoneySchema,
  currency: z.enum(EXPENSE_CURRENCIES).default('NGN'),
  returned_on: dateSchema,
  reference: optionalText(120),
  notes: optionalNote(),
  transaction_by_name: optionalText(160),
  receipt: editUuid(),
})

export type DepartmentalReturnForm = z.infer<typeof departmentalReturnFormSchema>

export function toDepartmentalReturnPayload(
  form: DepartmentalReturnForm,
  scope: {
    event: string
    branch: string | null
    zone: string | null
    recordedBy: string
    transactionByName?: string | null
  },
): Record<string, unknown> {
  return {
    event: scope.event,
    department_label: form.department_label,
    category_key: form.category_key,
    amount: form.amount,
    currency: form.currency,
    returned_on: form.returned_on,
    reference: form.reference ?? null,
    notes: form.notes ?? null,
    transaction_by_name: scope.transactionByName ?? form.transaction_by_name ?? null,
    receipt: form.receipt ?? null,
    branch: scope.branch,
    zone: scope.zone,
    recorded_by: scope.recordedBy,
  }
}

/**
 * Fund allocation (0170): a block of funds released to a named leader
 * for batch spending. holder_label is the display name (typed or picked
 * from the people register); holder_person links the register row when
 * one was picked. Branch/zone/recorded_by are route-stamped.
 */
export const allocationFormSchema = z.object({
  holder_person: uuidSchema.nullable().optional(),
  holder_label: z
    .string()
    .trim()
    .min(1, 'Name the team leader holding the funds')
    .max(160),
  amount: positiveMoneySchema,
  currency: z.enum(EXPENSE_CURRENCIES).default('NGN'),
  purpose: z.string().trim().min(1, 'Say what the funds are for').max(200),
  allocated_on: dateSchema,
  /** Evidence file id (0171), uploaded before the create via the expense upload route. */
  attachment_id: uuidSchema.nullable().optional(),
  reference: optionalText(120),
  notes: optionalNote(),
  transaction_by_name: optionalText(160),
})

export type AllocationForm = z.infer<typeof allocationFormSchema>

export function toAllocationPayload(
  form: AllocationForm,
  scope: {
    branch: string | null
    zone: string | null
    recordedBy: string
    transactionByName?: string | null
  },
): Record<string, unknown> {
  return {
    holder_person: form.holder_person ?? null,
    holder_label: form.holder_label,
    attachment_id: form.attachment_id ?? null,
    amount: form.amount,
    currency: form.currency,
    purpose: form.purpose,
    allocated_on: form.allocated_on,
    reference: form.reference ?? null,
    notes: form.notes ?? null,
    transaction_by_name: scope.transactionByName ?? form.transaction_by_name ?? null,
    branch: scope.branch,
    zone: scope.zone,
    recorded_by: scope.recordedBy,
  }
}
