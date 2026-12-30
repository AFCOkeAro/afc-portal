import { buildXlsx } from '../../../utils/xlsx'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  zoneScopeFilter,
} from '../../../utils/portal'

/**
 * GET /api/events/:id/finance-report?format=xlsx|csv|doc|pdf
 *
 * Standard post-event accounting report (Dec 2026): summary totals plus
 * the income, expense, budget, settlement and allocation ledgers.
 * Same read gate and branch/zone predicate as the expense ledger.
 * Amounts fold across currencies exactly like the in-app totals
 * (single-currency events are the norm; the currency column rides
 * along on every line so a mixed event can still be split by hand).
 */

type Row = Record<string, unknown>

function num(value: unknown): number {
  return Number(value ?? 0)
}

function money(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function csvCell(value: unknown): string {
  const text = String(value ?? '')
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Convert typographic/Unicode text into PDF-safe single-byte ASCII so xref
 *  offsets and stream lengths stay byte-accurate in the minimal writer. */
function pdfSafe(value: string): string {
  return value
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E]/g, '?')
}

/** Minimal single-font PDF writer (text lines, no assets). */
function buildPdf(title: string, lines: string[]): Buffer {
  const escPdf = (line: string) =>
    pdfSafe(line).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  const perPage = 45
  const pages: string[] = []
  for (let i = 0; i < lines.length; i += perPage) {
    const chunk = lines.slice(i, i + perPage)
    const content =
      'BT /F1 11 Tf 40 800 Td 14 TL ' +
      chunk.map((line) => `(${escPdf(line.slice(0, 110))}) Tj T*`).join(' ') +
      ' ET'
    pages.push(content)
  }
  if (pages.length === 0) pages.push('')
  const objects: string[] = []
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  const pageIds = pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')
  objects.push(`<< /Type /Pages /Kids [${pageIds}] /Count ${pages.length} >>`)
  pages.forEach((content, i) => {
    const pageObj = 3 + i * 2
    const contentObj = pageObj + 1
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${contentObj} 0 R >>`,
    )
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  })
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  void title
  const xrefStart = Buffer.byteLength(pdf, 'latin1')
  const xref = offsets.length
  pdf += `xref\n0 ${xref + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${xref + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  return Buffer.from(pdf, 'latin1')
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_expenses', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  const format = String(getQuery(event).format ?? 'xlsx')
  if (!['xlsx', 'csv', 'doc', 'pdf'].includes(format)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'format must be xlsx, csv, doc or pdf',
    })
  }

  try {
    const eventRow = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'events',
      id,
      { fields: ['id', 'title', 'currency'], scope: eventScopeFilter(scope) },
    )
    const predicate = mergeFilters(
      { event: { _eq: id } },
      scope.isArea
        ? undefined
        : scope.zoneIds.length > 0
          ? zoneScopeFilter(scope)
          : scopeFilter(scope),
    )
    const [income, expenses, budgets, settlements, allocations, returns] =
      await Promise.all([
        listItems<Row>(event, scope, 'event_income', {
          filter: mergeFilters(predicate, { voided_at: { _null: true } }),
          fields: [
            'source',
            'source_other_label',
            'amount',
            'currency',
            'received_on',
            'reference',
            'notes',
          ],
          sort: 'received_on',
          limit: -1,
        }),
        listItems<Row>(event, scope, 'event_expenses', {
          filter: predicate,
          fields: [
            'category',
            'category_other_label',
            'amount',
            'currency',
            'funding_source',
            'spent_on',
            'notes',
            'allocation_id',
          ],
          sort: 'spent_on',
          limit: -1,
        }),
        listItems<Row>(event, scope, 'event_budgets', {
          filter: { event: { _eq: id } },
          fields: ['category_key', 'amount', 'notes', 'created_at'],
          sort: '-created_at',
          limit: -1,
        }),
        listItems<Row>(event, scope, 'event_settlements', {
          filter: mergeFilters(predicate, { voided_at: { _null: true } }),
          fields: [
            'retired_to',
            'retired_to_label',
            'category_key',
            'amount',
            'currency',
            'retired_on',
            'reference',
          ],
          sort: 'retired_on',
          limit: -1,
        }),
        listItems<Row>(event, scope, 'event_fund_allocations', {
          filter: predicate,
          fields: [
            'holder_label',
            'amount',
            'currency',
            'purpose',
            'allocated_on',
            'reference',
          ],
          sort: 'allocated_on',
          limit: -1,
        }),
        listItems<Row>(event, scope, 'event_departmental_returns', {
          filter: mergeFilters(predicate, { voided_at: { _null: true } }),
          fields: [
            'department_label',
            'category_key',
            'amount',
            'currency',
            'returned_on',
            'reference',
            'notes',
          ],
          sort: 'returned_on',
          limit: -1,
        }),
      ])

    const incomeRows = income.data ?? []
    const expenseRows = expenses.data ?? []
    const settlementRows = settlements.data ?? []
    const allocationRows = allocations.data ?? []
    const returnRows = returns.data ?? []
    // Latest budget line per category wins (0045 precedent).
    const latestBudget = new Map<string, Row>()
    for (const row of budgets.data ?? []) {
      const key = String(row.category_key ?? '')
      if (!latestBudget.has(key)) latestBudget.set(key, row)
    }
    const budgetRows = [...latestBudget.values()]

    const incomeTotal = incomeRows.reduce((s, r) => s + num(r.amount), 0)
    const expenseTotal = expenseRows.reduce((s, r) => s + num(r.amount), 0)
    const settledTotal = settlementRows.reduce((s, r) => s + num(r.amount), 0)
    const budgetTotal = budgetRows.reduce((s, r) => s + num(r.amount), 0)
    const drawnByAllocation = new Map<string, number>()
    for (const row of expenseRows) {
      if (!row.allocation_id) continue
      const key = String(row.allocation_id)
      drawnByAllocation.set(key, (drawnByAllocation.get(key) ?? 0) + num(row.amount))
    }

    const title = String(eventRow.title ?? 'Event')
    const currency = String(eventRow.currency ?? '')
    const summaryLines = [
      `Apostolic Faith Church — Event accounting report`,
      `Event: ${title}`,
      `Income received: ${money(incomeTotal)} ${currency}`,
      `Total budget planned: ${money(budgetTotal)} ${currency}`,
      `Total spent: ${money(expenseTotal)} ${currency}`,
      `Balance (income - spent): ${money(incomeTotal - expenseTotal)} ${currency}`,
      `Retired back: ${money(settledTotal)} ${currency}`,
      `Excess still to retire: ${money(incomeTotal - expenseTotal - settledTotal)} ${currency}`,
    ]

    const incomeSheet = {
      name: 'Income',
      header: ['Date', 'Source', 'Amount', 'Currency', 'Reference', 'Notes'],
      rows: incomeRows.map((r) => [
        String(r.received_on ?? ''),
        String(r.source_other_label ?? r.source ?? ''),
        money(num(r.amount)),
        String(r.currency ?? ''),
        String(r.reference ?? ''),
        String(r.notes ?? ''),
      ]),
    }
    const expenseSheet = {
      name: 'Expenses',
      header: ['Date', 'Category', 'Amount', 'Currency', 'Notes'],
      rows: expenseRows.map((r) => [
        String(r.spent_on ?? ''),
        String(r.category_other_label ?? r.category ?? ''),
        money(num(r.amount)),
        String(r.currency ?? ''),
        String(r.notes ?? ''),
      ]),
    }
    const summarySheet = {
      name: 'Summary',
      header: ['Item', 'Amount'],
      rows: summaryLines.slice(2).map((line) => {
        const [item, amount] = line.split(': ')
        return [item ?? '', (amount ?? '').replace(` ${currency}`, '')]
      }),
    }
    const returnsSheet = {
      name: 'Departmental returns',
      header: ['Date', 'Department', 'Category', 'Amount', 'Currency', 'Reference'],
      rows: returnRows.map((r) => [
        String(r.returned_on ?? ''),
        String(r.department_label ?? ''),
        String(r.category_key ?? ''),
        money(num(r.amount)),
        String(r.currency ?? ''),
        String(r.reference ?? ''),
      ]),
    }
    const budgetsSheet = {
      name: 'Budgets',
      header: ['Category', 'Budget', 'Notes'],
      rows: budgetRows.map((r) => [
        String(r.category_key ?? ''),
        money(num(r.amount)),
        String(r.notes ?? ''),
      ]),
    }
    const settlementsSheet = {
      name: 'Retirements',
      header: ['Date', 'Retired to', 'Category', 'Amount', 'Currency', 'Reference'],
      rows: settlementRows.map((r) => [
        String(r.retired_on ?? ''),
        String(r.retired_to_label ?? r.retired_to ?? ''),
        String(r.category_key ?? ''),
        money(num(r.amount)),
        String(r.currency ?? ''),
        String(r.reference ?? ''),
      ]),
    }
    const allocationsSheet = {
      name: 'Allocations',
      header: ['Leader', 'Purpose', 'Allocated', 'Drawn', 'Left', 'Currency'],
      rows: allocationRows.map((r) => {
        const allocated = num(r.amount)
        const drawn = drawnByAllocation.get(String(r.id)) ?? 0
        return [
          String(r.holder_label ?? ''),
          String(r.purpose ?? ''),
          money(allocated),
          money(drawn),
          money(allocated - drawn),
          String(r.currency ?? ''),
        ]
      }),
    }

    const stamp = new Date().toISOString().slice(0, 10)
    const base = `event-finance-${stamp}`

    if (format === 'xlsx') {
      const buffer = buildXlsx([
        summarySheet,
        incomeSheet,
        expenseSheet,
        budgetsSheet,
        settlementsSheet,
        returnsSheet,
        allocationsSheet,
      ])
      setHeader(
        event,
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      )
      setHeader(event, 'Content-Disposition', `attachment; filename="${base}.xlsx"`)
      return buffer
    }

    const lines: string[] = [...summaryLines, '']
    const pushSection = (heading: string, header: string[], rows: string[][]) => {
      lines.push(heading)
      if (rows.length === 0) lines.push('(none)')
      else {
        lines.push(header.join(' | '))
        for (const row of rows) lines.push(row.join(' | '))
      }
      lines.push('')
    }
    pushSection('INCOME', incomeSheet.header, incomeSheet.rows)
    pushSection('EXPENSES', expenseSheet.header, expenseSheet.rows)
    pushSection('BUDGETS (latest per category)', budgetsSheet.header, budgetsSheet.rows)
    pushSection('RETIREMENTS', settlementsSheet.header, settlementsSheet.rows)
    pushSection('DEPARTMENTAL RETURNS', returnsSheet.header, returnsSheet.rows)
    pushSection('ALLOCATIONS', allocationsSheet.header, allocationsSheet.rows)

    if (format === 'csv') {
      const csvLines: string[] = []
      const section = (heading: string, header: string[], rows: string[][]) => {
        csvLines.push(heading)
        csvLines.push(header.map(csvCell).join(','))
        for (const row of rows) csvLines.push(row.map(csvCell).join(','))
        csvLines.push('')
      }
      csvLines.push(summaryLines.join(' | '))
      section('INCOME', incomeSheet.header, incomeSheet.rows)
      section('EXPENSES', expenseSheet.header, expenseSheet.rows)
      section('BUDGETS', budgetsSheet.header, budgetsSheet.rows)
      section('RETIREMENTS', settlementsSheet.header, settlementsSheet.rows)
      section('DEPARTMENTAL RETURNS', returnsSheet.header, returnsSheet.rows)
      section('ALLOCATIONS', allocationsSheet.header, allocationsSheet.rows)
      setHeader(event, 'Content-Type', 'text/csv; charset=utf-8')
      setHeader(event, 'Content-Disposition', `attachment; filename="${base}.csv"`)
      return csvLines.join('\n')
    }

    if (format === 'doc') {
      const table = (caption: string, header: string[], rows: string[][]) =>
        `<h2>${esc(caption)}</h2><table border="1" cellspacing="0" cellpadding="4"><tr>${header.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`
      const html =
        `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(title)} — Accounting report</title></head><body>` +
        `<h1>Apostolic Faith Church — Event accounting report</h1><h2>${esc(title)}</h2>` +
        summaryLines
          .slice(2)
          .map((line) => `<p>${esc(line)}</p>`)
          .join('') +
        table('Income', incomeSheet.header, incomeSheet.rows) +
        table('Expenses', expenseSheet.header, expenseSheet.rows) +
        table('Budgets (latest per category)', budgetsSheet.header, budgetsSheet.rows) +
        table('Retirements', settlementsSheet.header, settlementsSheet.rows) +
        table('Departmental returns', returnsSheet.header, returnsSheet.rows) +
        table('Allocations', allocationsSheet.header, allocationsSheet.rows) +
        `</body></html>`
      setHeader(event, 'Content-Type', 'application/msword')
      setHeader(event, 'Content-Disposition', `attachment; filename="${base}.doc"`)
      return html
    }

    // pdf
    const buffer = buildPdf(title, lines)
    setHeader(event, 'Content-Type', 'application/pdf')
    setHeader(event, 'Content-Disposition', `attachment; filename="${base}.pdf"`)
    return buffer
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'finance_report_store', '0169')
  }
})
