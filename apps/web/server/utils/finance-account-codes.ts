/**
 * Finance account codes / chart of accounts (restructure Phase 2).
 *
 * Shared validation for the global finance_account_codes register. Codes are
 * normalised uppercase and constrained to a short dash/alphanumeric key;
 * names, types, category, description, active and sort are validated here so
 * the API routes and tests apply the same rules.
 */
export const FINANCE_ACCOUNT_TYPES = [
  'income',
  'expense',
  'asset',
  'liability',
  'equity',
] as const
export type FinanceAccountType = (typeof FINANCE_ACCOUNT_TYPES)[number]

export const FINANCE_ACCOUNT_TYPE_LABELS: Record<FinanceAccountType, string> = {
  income: 'Income',
  expense: 'Expense',
  asset: 'Asset',
  liability: 'Liability',
  equity: 'Equity',
}

export interface FinanceAccountCodeInput {
  code: string
  name: string
  account_type: FinanceAccountType
  category: string | null
  description: string | null
  active: boolean
  sort: number
}

export interface FinanceAccountCodeValidation {
  values: Partial<FinanceAccountCodeInput>
  errors: Record<string, string>
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function validateFinanceAccountCode(
  raw: Record<string, unknown>,
  options: { partial?: boolean } = {},
): FinanceAccountCodeValidation {
  const partial = options.partial === true
  const errors: Record<string, string> = {}
  const values: Partial<FinanceAccountCodeInput> = {}

  if (!partial || raw.code !== undefined) {
    const code = text(raw.code).toUpperCase()
    if (!/^[A-Z][A-Z0-9-]{1,15}$/.test(code)) {
      errors.code = 'Code must be 2-16 uppercase letters, digits or hyphens'
    } else {
      values.code = code
    }
  }
  if (!partial || raw.name !== undefined) {
    const name = text(raw.name)
    if (name.length < 2 || name.length > 120) {
      errors.name = 'Name must be between 2 and 120 characters'
    } else {
      values.name = name
    }
  }
  if (!partial || raw.account_type !== undefined) {
    const type = text(raw.account_type)
    if (!(FINANCE_ACCOUNT_TYPES as readonly string[]).includes(type)) {
      errors.account_type = `Account type must be one of ${FINANCE_ACCOUNT_TYPES.join(', ')}`
    } else {
      values.account_type = type as FinanceAccountType
    }
  }
  if (!partial || raw.category !== undefined) {
    const category = text(raw.category)
    if (category.length > 80) errors.category = 'Category must be 80 characters or fewer'
    else values.category = category === '' ? null : category
  }
  if (!partial || raw.description !== undefined) {
    const description = text(raw.description)
    if (description.length > 500) {
      errors.description = 'Description must be 500 characters or fewer'
    } else values.description = description === '' ? null : description
  }
  if (!partial || raw.active !== undefined) {
    if (raw.active === undefined && partial) {
      // omit
    } else if (typeof raw.active !== 'boolean') {
      errors.active = 'Active must be true or false'
    } else values.active = raw.active
  }
  if (!partial || raw.sort !== undefined) {
    const sort = raw.sort === undefined || raw.sort === '' ? 0 : Number(raw.sort)
    if (!Number.isInteger(sort) || sort < 0 || sort > 9999) {
      errors.sort = 'Sort must be a whole number between 0 and 9999'
    } else values.sort = sort
  }
  return { values, errors }
}
