import ExcelJS from 'exceljs'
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
import { csvResponse, getPortalScope, listItems, requireCan } from '../../../utils/portal'

/**
 * Prior-year CSV/XLSX templates (AFC-485, extended 2026-12-03).
 *
 * GET /api/imports/:domain/template           CSV (header + example)
 * GET /api/imports/:domain/template?format=xlsx
 *                                             Excel workbook
 *
 * The People workbook is the one the board asked for: every field the staff
 * form writes, required headers marked with `*`, a real branch-code dropdown,
 * enum dropdowns and date cells that reject a non-date. The importer still
 * validates every row server-side; Excel validation is a convenience.
 */
const READ_COLLECTION: Record<ImportDomain, string> = {
  attendance: 'attendance_sessions',
  blessings: 'blessings',
  people: 'people',
  finance: 'branch_financial_records',
}

interface BranchOption {
  code: string
  name: string
}

interface ValidationRule {
  type: string
  operator?: string
  allowBlank?: boolean
  formulae?: Array<string | Date>
  showErrorMessage?: boolean
  errorTitle?: string
  error?: string
}

/** ExcelJS supports this at runtime; its bundled d.ts omits the property. */
type WorksheetWithValidations = ExcelJS.Worksheet & {
  dataValidations: { add(range: string, rule: ValidationRule): void }
}

async function peopleWorkbook(
  event: Parameters<typeof listItems>[0],
  scope: Awaited<ReturnType<typeof getPortalScope>>,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Apostolic Faith Church'
  workbook.created = new Date()

  const data = workbook.addWorksheet('People', {
    views: [{ state: 'frozen', ySplit: 1 }],
  }) as WorksheetWithValidations
  data.addRow([...PEOPLE_IMPORT_HEADER])
  const headerRow = data.getRow(1)
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  headerRow.alignment = { vertical: 'middle', wrapText: true }
  PEOPLE_IMPORT_COLUMNS.forEach((column, index) => {
    const cell = headerRow.getCell(index + 1)
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: column.required ? 'FF9A3412' : 'FF1F2937' },
    }
    data.getColumn(index + 1).width = Math.min(32, Math.max(14, column.key.length + 4))
    if (column.date) data.getColumn(index + 1).numFmt = 'yyyy-mm-dd'
  })

  // Branch dropdown from the real branch table (hidden sheet keeps the list
  // off the data entry surface and avoids Excel's 255-character inline cap).
  const branches = await listItems<BranchOption>(event, scope, 'branches', {
    fields: ['code', 'name'],
    sort: 'code',
    limit: -1,
  })
  const branchSheet = workbook.addWorksheet('Branches', { state: 'hidden' })
  branchSheet.addRow(['code', 'name'])
  branches.data.forEach((branch) => branchSheet.addRow([branch.code, branch.name]))
  if (branches.data.length > 0) {
    const branchColumn = PEOPLE_IMPORT_COLUMNS.findIndex(
      (column) => column.key === 'branch_code',
    )
    const letter = data.getColumn(branchColumn + 1).letter
    data.dataValidations.add(`${letter}2:${letter}5001`, {
      type: 'list',
      allowBlank: false,
      formulae: [`Branches!$A$2:$A$${branches.data.length + 1}`],
      showErrorMessage: true,
      errorTitle: 'Branch code',
      error: 'Pick a branch code from the list.',
    })
  }

  // Enum dropdowns and date rules.
  PEOPLE_IMPORT_COLUMNS.forEach((column, index) => {
    const letter = data.getColumn(index + 1).letter
    const range = `${letter}2:${letter}5001`
    const values = PEOPLE_ENUM_OPTIONS[column.key]
    if (values) {
      data.dataValidations.add(range, {
        type: 'list',
        allowBlank: true,
        formulae: [`"${values.join(',')}"`],
        showErrorMessage: true,
        errorTitle: column.key,
        error: `Choose one of: ${values.join(', ')}`,
      })
    }
    if (column.date) {
      data.dataValidations.add(range, {
        type: 'date',
        operator: 'between',
        allowBlank: true,
        formulae: [new Date(1900, 0, 1), new Date()],
        showErrorMessage: true,
        errorTitle: 'Date',
        error: 'Enter a real date as YYYY-MM-DD.',
      })
    }
    if (column.bool) {
      data.dataValidations.add(range, {
        type: 'list',
        allowBlank: true,
        formulae: ['"yes,no"'],
        showErrorMessage: true,
        errorTitle: column.key,
        error: 'Choose yes or no.',
      })
    }
  })

  const instructions = workbook.addWorksheet('Instructions')
  instructions.columns = [{ width: 28 }, { width: 100 }]
  const lines: Array<[string, string]> = [
    ['How to use this template', 'Fill the People sheet. Do not rename the sheet.'],
    [
      'Required columns',
      PEOPLE_IMPORT_COLUMNS.filter((column) => column.required)
        .map((column) => column.key)
        .join(', '),
    ],
    ['Identity', 'Every row needs at least one of phone or email.'],
    ['Branch code', 'Pick from the dropdown; the code is the branch short code.'],
    ['Dates', 'Use the date pickers or type YYYY-MM-DD. Invalid dates are rejected.'],
    ['Yes/no columns', 'consent_data, consent_media, is_entrepreneur, is_youth.'],
    ['Guardian', 'For a minor, enter the guardian person UUID (optional here).'],
    ['Re-import', 'An existing person (same email/phone) is skipped, never overwritten.'],
  ]
  for (const [label, value] of lines) {
    const row = instructions.addRow([label, value])
    row.getCell(1).font = { bold: true }
    row.getCell(2).alignment = { wrapText: true, vertical: 'top' }
  }
  const examples = instructions.addRow(['Example row', ''])
  examples.getCell(1).font = { bold: true }
  PEOPLE_IMPORT_COLUMNS.forEach((column) => {
    const sample =
      column.key === 'branch_code'
        ? 'OKE-ARO'
        : column.key === 'first_name'
          ? 'Adaeze'
          : column.key === 'last_name'
            ? 'Okafor'
            : column.key === 'gender'
              ? 'female'
              : column.key === 'phone'
                ? '08031234567'
                : column.key === 'date_of_birth'
                  ? '1994-06-12'
                  : column.key === 'membership_status'
                    ? 'member'
                    : ''
    if (sample) {
      instructions.addRow([column.key, sample])
    }
  })

  const buffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(buffer)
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
    const buffer =
      domain === 'people'
        ? await peopleWorkbook(event, scope)
        : await (async () => {
            const workbook = new ExcelJS.Workbook()
            const sheet = workbook.addWorksheet('Data')
            sheet.addRow(IMPORT_TEMPLATES[domain].header)
            sheet.addRow(IMPORT_TEMPLATES[domain].example)
            sheet.getRow(1).font = { bold: true }
            const out = await workbook.xlsx.writeBuffer()
            return Buffer.from(out)
          })()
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
