/**
 * People import workbook builder.
 *
 * Kept in a pure util (no Nuxt event plumbing) so the route and contract
 * tests exercise the same header, hidden Lists sheet and cell validations.
 * Every constrained column references its own Lists column by header key;
 * nested validation uses errorStyle="stop" so typing a value outside the
 * dropdown is refused, not silently accepted.
 */
import {
  PEOPLE_ENUM_OPTIONS,
  PEOPLE_IMPORT_COLUMNS,
  PEOPLE_IMPORT_HEADER,
} from './people-import'
import { buildXlsx, type XlsxSheet, type XlsxValidation } from './xlsx'

export interface PeopleTemplateBranch {
  code: string
  name: string
}

export function columnLetter(index: number): string {
  let value = index
  let result = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    result = String.fromCharCode(65 + remainder) + result
    value = Math.floor((value - 1) / 26)
  }
  return result
}

export function enumListsSheet(): XlsxSheet {
  const keys = Object.keys(PEOPLE_ENUM_OPTIONS)
  const rows: string[][] = []
  const max = Math.max(...keys.map((key) => PEOPLE_ENUM_OPTIONS[key]?.length ?? 0))
  for (let row = 0; row < max; row += 1) {
    rows.push(keys.map((key) => PEOPLE_ENUM_OPTIONS[key]?.[row] ?? ''))
  }
  return {
    name: 'Lists',
    header: keys,
    rows,
    hidden: true,
    widths: Object.fromEntries(keys.map((key, index) => [index + 1, 24])),
  }
}

function enumListFormula(key: string, count: number): string {
  const index = Object.keys(PEOPLE_ENUM_OPTIONS).indexOf(key) + 1
  const letter = columnLetter(index)
  return `Lists!$${letter}$2:$${letter}$${count + 1}`
}

export function peopleSheet(branches: PeopleTemplateBranch[]): XlsxSheet {
  const requiredColumns = PEOPLE_IMPORT_COLUMNS.map((column, index) =>
    column.required ? index + 1 : 0,
  ).filter((value) => value > 0)
  const dateColumns = PEOPLE_IMPORT_COLUMNS.map((column, index) =>
    column.date ? index + 1 : 0,
  ).filter((value) => value > 0)
  const widths: Record<number, number> = {}
  PEOPLE_IMPORT_COLUMNS.forEach((column, index) => {
    widths[index + 1] = Math.min(32, Math.max(14, column.key.length + 4))
  })

  const validations: XlsxValidation[] = []
  PEOPLE_IMPORT_COLUMNS.forEach((column, index) => {
    const letter = columnLetter(index + 1)
    const sqref = `${letter}2:${letter}5001`
    if (column.key === 'branch_code' && branches.length > 0) {
      validations.push({
        sqref,
        type: 'list',
        formula1: `Branches!$A$2:$A$${branches.length + 1}`,
        allowBlank: false,
        errorTitle: 'Branch code',
        error: 'Pick a branch code from the list.',
        promptTitle: 'Branch code',
        prompt: 'Choose a branch code from the dropdown list.',
      })
    }
    const values = PEOPLE_ENUM_OPTIONS[column.key]
    if (values) {
      validations.push({
        sqref,
        type: 'list',
        formula1: enumListFormula(column.key, values.length),
        allowBlank: true,
        errorTitle: `${column.key} — invalid value`,
        error: `Choose one of the dropdown values: ${values.join(', ')}`,
        promptTitle: column.key,
        prompt: `Choose a value from the dropdown list only: ${values.join(', ')}`,
      })
    }
    if (column.bool) {
      validations.push({
        sqref,
        type: 'list',
        formula1: '"yes,no"',
        allowBlank: true,
        errorTitle: `${column.key} — invalid value`,
        error: 'Choose yes or no from the dropdown list.',
        promptTitle: column.key,
        prompt: 'Choose yes or no.',
      })
    }
    if (column.date) {
      validations.push({
        sqref,
        type: 'date',
        operator: 'between',
        formula1: 'DATE(1900,1,1)',
        formula2: 'TODAY()',
        allowBlank: true,
        errorTitle: `${column.key} — invalid date`,
        error:
          'Enter a real calendar date in the required sequence YYYY-MM-DD (not earlier than 1900 or in the future).',
        promptTitle: column.key,
        prompt: 'Required date sequence: YYYY-MM-DD (for example 1994-06-12).',
      })
    }
    if (column.key === 'address_latitude') {
      validations.push({
        sqref,
        type: 'decimal',
        operator: 'between',
        formula1: '-90',
        formula2: '90',
        allowBlank: true,
        errorTitle: 'address_latitude — invalid number',
        error: 'Enter a latitude between -90 and 90.',
      })
    }
    if (column.key === 'address_longitude') {
      validations.push({
        sqref,
        type: 'decimal',
        operator: 'between',
        formula1: '-180',
        formula2: '180',
        allowBlank: true,
        errorTitle: 'address_longitude — invalid number',
        error: 'Enter a longitude between -180 and 180.',
      })
    }
    if (column.key === 'years_experience') {
      validations.push({
        sqref,
        type: 'whole',
        operator: 'between',
        formula1: '0',
        formula2: '80',
        allowBlank: true,
        errorTitle: 'years_experience — invalid number',
        error: 'Enter a whole number between 0 and 80.',
      })
    }
    if (column.key === 'admission_year' || column.key === 'graduation_year') {
      validations.push({
        sqref,
        type: 'whole',
        operator: 'between',
        formula1: '1950',
        formula2: '2100',
        allowBlank: true,
        errorTitle: `${column.key} — invalid year`,
        error: 'Enter a whole year between 1950 and 2100.',
      })
    }
  })

  return {
    name: 'People',
    header: [...PEOPLE_IMPORT_HEADER],
    requiredColumns,
    dateColumns,
    widths,
    validations,
  }
}

export function peopleInstructionRows(): string[][] {
  const rows: string[][] = [
    ['How to use this template', 'Fill the People sheet. Do not rename the sheet.'],
    [
      'Required columns',
      PEOPLE_IMPORT_COLUMNS.filter((column) => column.required)
        .map((column) => column.key)
        .join(', '),
    ],
    ['Identity', 'Every row needs at least one of phone or email.'],
    ['Branch code', 'Pick from the dropdown; the code is the branch short code.'],
    [
      'Dates',
      'Required date sequence: YYYY-MM-DD (for example 1994-06-12). Use the date picker or type exactly that format; other formats and impossible dates are rejected.',
    ],
    [
      'Yes/no columns',
      'consent_data, consent_media, is_entrepreneur, is_youth (dropdown: yes/no).',
    ],
    [
      'Dropdown-only cells',
      'Gender, membership, marital, employment, education and education sub-fields accept only the listed dropdown values; typed values outside the list are rejected.',
    ],
    [
      'Number cells',
      'Latitude/longitude, years of experience, admission and graduation years reject non-numeric or out-of-range values.',
    ],
    ['Guardian', 'For a minor, enter the guardian person UUID (optional here).'],
    ['Re-import', 'An existing person (same email/phone) is skipped, never overwritten.'],
    ['Example row', ''],
  ]
  const examples: Record<string, string> = {
    branch_code: 'OKE-ARO',
    first_name: 'Adaeze',
    last_name: 'Okafor',
    gender: 'female',
    phone: '08031234567',
    email: 'adaeze@example.com',
    date_of_birth: '1994-06-12',
    membership_status: 'member',
    person_type: 'member',
  }
  for (const column of PEOPLE_IMPORT_COLUMNS) {
    if (examples[column.key]) rows.push([column.key, examples[column.key]!])
  }
  return rows
}

export function buildPeopleTemplateWorkbook(branches: PeopleTemplateBranch[]): Buffer {
  return buildXlsx([
    peopleSheet(branches),
    {
      name: 'Branches',
      header: ['code', 'name'],
      rows: branches.map((branch) => [branch.code, branch.name]),
      hidden: true,
      widths: { 1: 18, 2: 36 },
    },
    enumListsSheet(),
    {
      name: 'Instructions',
      header: ['Item', 'Detail'],
      rows: peopleInstructionRows(),
      widths: { 1: 28, 2: 100 },
    },
  ])
}
