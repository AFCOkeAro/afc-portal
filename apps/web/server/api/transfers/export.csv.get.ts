import { TRANSFER_CSV_COLUMNS } from '@afc/shared'
import { csvResponse, getPortalScope, listItems, requireCan } from '../../utils/portal'
import { logScopedQuery, transferScope } from '../../utils/office'
import { enrichTransferRows } from '../../utils/transfer-display'

/**
 * GET /api/transfers/export.csv?status= — permission-scoped CSV (US-U2 §9.2
 * pattern). Streams the same scoped query as the list over the same
 * collector shape, so the export cannot drift from the page.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'transfers', 'read')

  const query = getQuery(event)
  const status = typeof query.status === 'string' ? query.status : undefined
  logScopedQuery(scope, 'transfers.export', { status: status ?? 'all' })

  const { data } = await listItems<Record<string, unknown>>(event, scope, 'transfers', {
    filter: { ...transferScope(scope), ...(status ? { status: { _eq: status } } : {}) },
    fields: ['id', ...TRANSFER_CSV_COLUMNS, 'other_branch'],
    limit: -1,
    sort: '-request_date',
  })
  const enriched = await enrichTransferRows(event, scope, data)
  const rows: string[][] = [
    [...TRANSFER_CSV_COLUMNS],
    ...enriched.map((row) =>
      TRANSFER_CSV_COLUMNS.map((column) => {
        if (column === 'person') return String(row.person_name ?? row.person ?? '')
        if (column === 'from_branch')
          return String(row.from_branch_name ?? row.from_branch ?? '')
        if (column === 'to_branch') return String(row.to_display ?? row.to_branch ?? '')
        return String(row[column] ?? '')
      }),
    ),
  ]
  return csvResponse(event, 'transfers.csv', rows)
})
