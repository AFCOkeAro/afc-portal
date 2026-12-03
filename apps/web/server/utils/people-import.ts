import { MEMBERSHIP_STATUSES, personFormSchema, toPersonPayload } from '@afc/shared'
import ExcelJS from 'exceljs'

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

export const PEOPLE_ENUM_OPTIONS: Record<string, readonly string[]> = {
  gender: ['male', 'female'],
  membership_status: MEMBERSHIP_STATUSES,
  marital_status: ['single', 'married', 'widowed', 'divorced', 'separated'],
  employment_status: [
    'employed',
    'self_employed',
    'unemployed',
    'student',
    'retired',
    'other',
  ],
  education_level: [
    'none',
    'primary',
    'secondary',
    'post_secondary',
    'undergraduate',
    'post_tertiary',
  ],
  primary_level: [
    'basic_1',
    'basic_2',
    'basic_3',
    'basic_4',
    'basic_5',
    'basic_6',
    'basic_7',
    'basic_8',
    'basic_9',
  ],
  secondary_level: ['upper_basic_1', 'upper_basic_2', 'upper_basic_3'],
  secondary_department: ['art', 'commercial', 'science'],
  post_secondary_status: ['awaiting_result', 'processing_admission'],
  post_secondary_level: ['nd_1', 'nd_2', 'hnd_1', 'hnd_2'],
  undergraduate_level: ['100', '200', '300', '400', '500', '600'],
  post_tertiary_status: ['graduated', 'nysc_awaiting', 'nysc_serving', 'postgraduate'],
  member_origin: ['member', 'other_area', 'visitor'],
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

  const parsed = personFormSchema.safeParse(candidate)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push(`${issue.path.join('.') || 'row'}: ${issue.message}`)
    }
  }
  if (errors.length > 0 || !parsed.success) return { payload: null, errors }
  return {
    payload: { ...toPersonPayload(parsed.data), branch: branchId },
    errors: [],
  }
}

/** Read the first worksheet into the same {header, rows} shape as parseCsv. */
export async function parsePeopleWorkbook(buffer: Buffer): Promise<{
  header: string[]
  rows: string[][]
}> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer)
  const sheet = workbook.worksheets[0]
  if (!sheet) return { header: [], rows: [] }
  const rows: string[][] = []
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values: string[] = []
    row.eachCell({ includeEmpty: true }, (cell) => {
      const value = cell.value
      if (value instanceof Date) {
        values.push(value.toISOString().slice(0, 10))
      } else if (value && typeof value === 'object' && 'result' in value) {
        values.push(String((value as { result?: unknown }).result ?? ''))
      } else {
        values.push(value === null || value === undefined ? '' : String(value).trim())
      }
    })
    rows.push(values)
  })
  const header = (rows.shift() ?? []).map((value) => value.trim())
  return { header, rows }
}
