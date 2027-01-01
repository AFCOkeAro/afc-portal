import { parseXlsx } from '../../../utils/xlsx'
import { getPortalScope, requireCan } from '../../../utils/portal'

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let cell = ''
  let row: string[] = []
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (ch !== '\r') cell += ch
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

function normalizedHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
}
function findColumn(headers: string[], candidates: string[]): number {
  return headers.findIndex((header) => candidates.some((name) => header.includes(name)))
}
function parseMoney(value: unknown): number {
  const cleaned = String(value ?? '')
    .replace(/,/g, '')
    .replace(/[^0-9.-]/g, '')
  const number = Number(cleaned)
  return Number.isFinite(number) ? Math.max(0, number) : 0
}

/** POST /api/finance/bank-reconciliation/import { filename, base64 } */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const body = (await readBody(event)) as { filename?: string; base64?: string }
  if (!body?.base64) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Upload an Excel or CSV bank statement',
    })
  }
  const filename = String(body.filename ?? 'statement.csv')
  const buffer = Buffer.from(body.base64, 'base64')
  const isZip = buffer.subarray(0, 2).toString('utf8') === 'PK'
  const rawRows =
    isZip || /\.xlsx?$/i.test(filename)
      ? (() => {
          const parsed = parseXlsx(buffer, ['transaction date', 'date'])
          return [parsed.header, ...parsed.rows]
        })()
      : parseCsv(buffer.toString('utf8'))
  if (rawRows.length < 2) {
    throw createError({
      statusCode: 422,
      statusMessage: 'No transaction rows found in the file',
    })
  }
  const headers = rawRows[0]!.map(normalizedHeader)
  const dateCol = findColumn(headers, ['transaction date', 'date'])
  const noCol = findColumn(headers, [
    'transaction no',
    'transaction number',
    'reference',
    'cheque',
    'chq',
  ])
  const detailCol = findColumn(headers, [
    'transaction details',
    'details',
    'description',
    'narration',
    'particulars',
  ])
  const withdrawalCol = findColumn(headers, ['withdrawal'])
  const depositCol = findColumn(headers, ['deposit'])
  if (dateCol < 0 && detailCol < 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Could not find transaction date/details columns in the file',
    })
  }
  let openingBalance: number | null = null
  const lines: Array<Record<string, unknown>> = []
  for (const row of rawRows.slice(1)) {
    const joined = row.map((cell) => normalizedHeader(cell ?? '')).join(' ')
    if (!joined.trim()) continue
    if (openingBalance === null && joined.includes('opening') && joined.includes('bal')) {
      const number = row.map(parseMoney).find((value) => value > 0)
      if (number !== undefined) openingBalance = number
    }
    const date = dateCol >= 0 ? String(row[dateCol] ?? '').trim() : ''
    const details = detailCol >= 0 ? String(row[detailCol] ?? '').trim() : ''
    const withdrawal = withdrawalCol >= 0 ? parseMoney(row[withdrawalCol]) : 0
    const deposit = depositCol >= 0 ? parseMoney(row[depositCol]) : 0
    if (!date && !details && !withdrawal && !deposit) continue
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) && !details) continue
    lines.push({
      date: date || null,
      transaction_no: noCol >= 0 ? String(row[noCol] ?? '').trim() || null : null,
      details: details || null,
      withdrawal,
      deposit,
    })
  }
  return {
    data: {
      rows: lines,
      opening_balance: openingBalance,
      source: isZip ? 'excel' : 'csv',
      columns: { dateCol, noCol, detailCol, withdrawalCol, depositCol },
    },
  }
})
