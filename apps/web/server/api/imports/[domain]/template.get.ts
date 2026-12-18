import {
  IMPORT_DOMAINS,
  IMPORT_TEMPLATES,
  templateCsv,
  type ImportDomain,
} from '../../../utils/prior-year-import'
import {
  PEOPLE_ENUM_OPTIONS,
  PEOPLE_IMPORT_COLUMNS,
  PEOPLE_IMPORT_HEADER,
} from '../../../utils/people-import'
import { buildXlsx, type XlsxSheet, type XlsxValidation } from '../../../utils/xlsx'
import { csvResponse, getPortalScope, listItems, requireCan } from '../../../utils/portal'

/**
 * Prior-year CSV/XLSX templates (AFC-485, extended 2026-12-03).
 *
 * GET /api/imports/:domain/template           CSV (header + example)
 * GET /api/imports/:domain/template?format=xlsx
 *                                             Excel workbook
 *
 * The People workbook carries every field the staff form writes: required
 * headers marked with `*`, a real branch-code dropdown, enum dropdowns and
 * date cells that reject a non-date. The importer still validates every row
 * server-side; Excel validation is a convenience.
 */
const READ_COLLECTION: Record<ImportDomain, string> = {
  attendance: 'attendance_sessions',
  blessings: 'blessings',
  people: 'people',
  finance: 'branch_financial_records',
  households: 'households',
  visitors: 'visitors',
  department_members: 'people_departments',
}

interface BranchOption {
  code: string
  name: string
}

function columnLetter(index: number): string {
  let value = index
  let result = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    result = String.fromCharCode(65 + remainder) + result
    value = Math.floor((value - 1) / 26)
  }
  return result
}

function peopleSheet(branches: BranchOption[]): XlsxSheet {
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
      })
    }
    const values = PEOPLE_ENUM_OPTIONS[column.key]
    if (values) {
      validations.push({
        sqref,
        type: 'list',
        formula1: `"${values.join(',')}"`,
        errorTitle: column.key,
        error: `Choose one of: ${values.join(', ')}`,
      })
    }
    if (column.bool) {
      validations.push({
        sqref,
        type: 'list',
        formula1: '"yes,no"',
        errorTitle: column.key,
        error: 'Choose yes or no.',
      })
    }
    if (column.date) {
      validations.push({
        sqref,
        type: 'date',
        formula1: 'DATE(1900,1,1)',
        formula2: 'TODAY()',
        errorTitle: 'Date',
        error: 'Enter a real date as YYYY-MM-DD.',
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

function instructionRows(): string[][] {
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
    ['Dates', 'Use the date picker or type YYYY-MM-DD. Invalid dates are rejected.'],
    ['Yes/no columns', 'consent_data, consent_media, is_entrepreneur, is_youth.'],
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

export default defineEventHandler(async (event): Promise<string | Buffer> => {
  const domain = getRouterParam(event, 'domain') as ImportDomain
  if (!(IMPORT_DOMAINS as readonly string[]).includes(domain)) {
    throw createError({
      statusCode: 404,
      statusMessage: `Unknown import domain. Use one of: ${IMPORT_DOMAINS.join(', ')}`,
      data: { code: 'unknown_domain' },
    })
  }
  const scope = await getPortalScope(event)
  requireCan(scope, READ_COLLECTION[domain], 'read')

  const format = String(getQuery(event).format ?? 'csv').toLowerCase()
  if (format === 'xlsx') {
    let buffer: Buffer
    if (domain === 'people') {
      const branches = await listItems<BranchOption>(event, scope, 'branches', {
        fields: ['code', 'name'],
        sort: 'code',
        limit: -1,
      })
      buffer = buildXlsx([
        peopleSheet(branches.data),
        {
          name: 'Branches',
          header: ['code', 'name'],
          rows: branches.data.map((branch) => [branch.code, branch.name]),
          hidden: true,
          widths: { 1: 18, 2: 36 },
        },
        {
          name: 'Instructions',
          header: ['Item', 'Detail'],
          rows: instructionRows(),
          widths: { 1: 28, 2: 100 },
        },
      ])
    } else {
      buffer = buildXlsx([
        {
          name: 'Data',
          header: IMPORT_TEMPLATES[domain].header,
          rows: [IMPORT_TEMPLATES[domain].example],
        },
      ])
    }
    setHeader(
      event,
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    setHeader(
      event,
      'Content-Disposition',
      `attachment; filename="${domain}-import-template.xlsx"`,
    )
    return buffer
  }

  return csvResponse(event, `${domain}-import-template.csv`, [
    ...templateCsv(domain)
      .trimEnd()
      .split('\n')
      .map((line) => line.split(',')),
  ])
})
