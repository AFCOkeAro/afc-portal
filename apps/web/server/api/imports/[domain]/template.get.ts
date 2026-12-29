import {
  IMPORT_DOMAINS,
  IMPORT_TEMPLATES,
  templateCsv,
  type ImportDomain,
} from '../../../utils/prior-year-import'
import { buildPeopleTemplateWorkbook } from '../../../utils/people-template'
import { buildXlsx } from '../../../utils/xlsx'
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
      buffer = buildPeopleTemplateWorkbook(branches.data)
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
