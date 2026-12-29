import {
  EDUCATION_LEVELS,
  MARITAL_STATUSES,
  MEMBER_ORIGINS,
  MEMBERSHIP_STATUSES,
  POST_SECONDARY_LEVELS,
  POST_SECONDARY_STATUSES,
  POST_TERTIARY_STATUSES,
  PRIMARY_LEVELS,
  SECONDARY_DEPARTMENTS,
  SECONDARY_LEVELS,
  UNDERGRADUATE_LEVELS,
  personFormSchema,
  toPersonPayload,
} from '@afc/shared'
import { parseXlsx } from './xlsx'

/**
 * People CSV/XLSX import (AFC-485, extended by the 2026-12-03 board batch).
 *
 * The template carries every field the staff People form writes. Required
 * columns end in ` *`; the marker is stripped before validation so the same
 * header works in CSV and in the Excel template. The Excel template also
 * carries a branch-code dropdown and real date validation; the server still
 * validates every row because a template is a convenience, not a control.
 */

export interface PeopleImportColumn {
  key: string
  required?: boolean
  date?: boolean
  bool?: boolean
  number?: boolean
  hint?: string
}

export const PEOPLE_IMPORT_COLUMNS: readonly PeopleImportColumn[] = [
  { key: 'branch_code', required: true },
  { key: 'first_name', required: true },
  { key: 'last_name', required: true },
  { key: 'preferred_name' },
  { key: 'other_names' },
  { key: 'gender' },
  { key: 'date_of_birth', date: true },
  { key: 'phone', hint: 'one of phone or email is required' },
  { key: 'email', hint: 'one of phone or email is required' },
  { key: 'alternate_phone' },
  { key: 'address' },
  { key: 'address_house_number' },
  { key: 'address_street' },
  { key: 'address_bus_stop' },
  { key: 'address_landmark' },
  { key: 'address_lga' },
  { key: 'address_city' },
  { key: 'address_state' },
  { key: 'address_country' },
  { key: 'address_latitude', number: true },
  { key: 'address_longitude', number: true },
  { key: 'membership_status' },
  { key: 'member_since', date: true },
  { key: 'marital_status' },
  { key: 'marriage_date', date: true },
  { key: 'occupation' },
  { key: 'years_experience', number: true },
  { key: 'employment_status' },
  { key: 'education_level' },
  { key: 'primary_level' },
  { key: 'secondary_level' },
  { key: 'secondary_department' },
  { key: 'post_secondary_status' },
  { key: 'post_secondary_level' },
  { key: 'undergraduate_level' },
  { key: 'admission_year', number: true },
  { key: 'course_of_study' },
  { key: 'institution' },
  { key: 'graduation_year', number: true },
  { key: 'post_tertiary_status' },
  { key: 'member_origin' },
  { key: 'other_area' },
  { key: 'other_branch' },
  { key: 'is_entrepreneur', bool: true },
  { key: 'professional_status' },
  { key: 'is_youth', bool: true },
  { key: 'locality' },
  { key: 'sub_location' },
  { key: 'person_type' },
  { key: 'consent_data', bool: true, hint: 'yes/no' },
  { key: 'consent_media', bool: true, hint: 'yes/no' },
  { key: 'guardian', hint: 'portal person UUID for a minor' },
] as const

export const PEOPLE_IMPORT_HEADER = PEOPLE_IMPORT_COLUMNS.map((column) =>
  column.required ? `${column.key} *` : column.key,
)

export const PEOPLE_IMPORT_EXAMPLE = PEOPLE_IMPORT_COLUMNS.map((column) => {
  if (column.key === 'branch_code') return 'OKE-ARO'
  if (column.key === 'first_name') return 'Adaeze'
  if (column.key === 'last_name') return 'Okafor'
  if (column.key === 'gender') return 'female'
  if (column.key === 'phone') return '08031234567'
  if (column.key === 'email') return 'adaeze@example.com'
  if (column.key === 'date_of_birth') return '1994-06-12'
  if (column.key === 'membership_status') return 'member'
  if (column.key === 'person_type') return 'member'
  return ''
})

/**
 * Dropdown values for every constrained People column. Each key matches a
 * column in PEOPLE_IMPORT_COLUMNS and is shared by the workbook dropdown and
 * the server-side validator, so the two can never drift to another column's
 * list (the education/marital mix-up reported on the template).
 */
export const PEOPLE_ENUM_OPTIONS: Record<string, readonly string[]> = {
  gender: ['male', 'female'],
  membership_status: MEMBERSHIP_STATUSES,
  marital_status: MARITAL_STATUSES,
  employment_status: [
    'employed',
    'self_employed',
    'unemployed',
    'student',
    'retired',
    'other',
  ],
  education_level: EDUCATION_LEVELS,
  primary_level: PRIMARY_LEVELS,
  secondary_level: SECONDARY_LEVELS,
  secondary_department: SECONDARY_DEPARTMENTS,
  post_secondary_status: POST_SECONDARY_STATUSES,
  post_secondary_level: POST_SECONDARY_LEVELS,
  undergraduate_level: UNDERGRADUATE_LEVELS,
  post_tertiary_status: POST_TERTIARY_STATUSES,
  member_origin: MEMBER_ORIGINS,
  person_type: ['visitor', 'member'],
}

const TEXT_KEYS = PEOPLE_IMPORT_COLUMNS.filter(
  (column) =>
    !column.date && !column.bool && !column.number && column.key !== 'branch_code',
).map((column) => column.key)

const BOOL_TRUE = new Set(['true', 'yes', 'y', '1'])
const BOOL_FALSE = new Set(['false', 'no', 'n', '0', ''])

function truthy(value: string): boolean | undefined {
  const text = value.trim().toLowerCase()
  if (BOOL_TRUE.has(text)) return true
  if (BOOL_FALSE.has(text)) return false
  return undefined
}

export function strictDateError(value: string): string | null {
  const text = value.trim()
  if (text === '') return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return 'expected YYYY-MM-DD'
  const date = new Date(`${text}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return 'not a calendar date'
  const [year, month, day] = text.split('-').map(Number)
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    return 'not a calendar date'
  }
  return null
}

export interface PeopleRowResult {
  payload: Record<string, unknown> | null
  errors: string[]
}

/**
 * Convert one row to the same payload the staff People form writes.
 *
 * Zod is the authority for enums, lengths and the minor/guardian rule; this
 * helper only translates spreadsheet strings into the types it expects.
 */
export function peopleRowPayload(
  values: Record<string, string>,
  branchId: string,
): PeopleRowResult {
  const errors: string[] = []
  const candidate: Record<string, unknown> = {}

  // Constrained cells accept only the exact dropdown value. Reject anything
  // else explicitly before Zod runs so the row error names the allowed list
  // instead of leaving a free-text value for a later layer to interpret.
  for (const [key, options] of Object.entries(PEOPLE_ENUM_OPTIONS)) {
    const value = (values[key] ?? '').trim()
    if (value === '') continue
    if (!options.includes(value)) {
      errors.push(`${key}: must be one of ${options.join(', ')}`)
    }
  }
  for (const key of TEXT_KEYS) {
    const value = (values[key] ?? '').trim()
    if (value !== '') candidate[key] = value
  }
  for (const key of ['date_of_birth', 'member_since', 'marriage_date']) {
    const value = (values[key] ?? '').trim()
    if (value === '') continue
    const dateError = strictDateError(value)
    if (dateError) errors.push(`${key}: ${dateError}`)
    else candidate[key] = value
  }
  for (const key of ['address_latitude', 'address_longitude', 'years_experience']) {
    const value = (values[key] ?? '').trim()
    if (value === '') continue
    const number = Number(value)
    if (!Number.isFinite(number)) errors.push(`${key}: expected a number`)
    else candidate[key] = number
  }
  for (const key of ['admission_year', 'graduation_year']) {
    const value = (values[key] ?? '').trim()
    if (value === '') continue
    const number = Number(value)
    if (!Number.isInteger(number)) errors.push(`${key}: expected a year`)
    else candidate[key] = number
  }
  for (const key of ['consent_data', 'consent_media', 'is_entrepreneur', 'is_youth']) {
    const raw = (values[key] ?? '').trim()
    const parsed = truthy(raw)
    if (parsed === undefined) {
      errors.push(`${key}: use yes or no`)
    } else if (raw !== '') {
      candidate[key] = parsed
    }
  }
  if (values.guardian) candidate.guardian = values.guardian.trim()
  // The column is NOT NULL DEFAULT 'member'; toPersonPayload writes null for
  // an omitted enum, which would bypass the default. Keep the DB default.
  if (!candidate.member_origin) candidate.member_origin = 'member'

  const parsed = personFormSchema.safeParse(candidate)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.') || 'row'
      const message = `${path}: ${issue.message}`
      if (!errors.includes(message)) errors.push(message)
    }
  }
  if (errors.length > 0 || !parsed.success) return { payload: null, errors }
  // Drop nulls so the insert uses each column default and never asks for a
  // column the app role was not granted. Explicit false/0/ survive.
  const clean = Object.fromEntries(
    Object.entries(toPersonPayload(parsed.data)).filter(
      ([, value]) => value !== null && value !== undefined,
    ),
  )
  return { payload: { ...clean, branch: branchId }, errors: [] }
}

/** Read the first worksheet into the same {header, rows} shape as parseCsv. */
export function parsePeopleWorkbook(buffer: Buffer): {
  header: string[]
  rows: string[][]
} {
  return parseXlsx(buffer, ['date_of_birth', 'member_since', 'marriage_date'])
}
