import type { Directive } from 'vue'

/**
 * Global table-standard enhancer (batch 171).
 *
 * The portal's table standard is sortable headers, filter/search, column
 * visibility and filtered CSV export. New tables implement those controls
 * explicitly with ColumnVisibilityMenu/useColumnVisibility. Legacy tables
 * opt into the same standard with `v-table-standard` instead of hand-copying
 * the toolbar into 70 files.
 *
 * The directive is deliberately non-invasive: it never replaces Vue-managed
 * table markup. It adds a toolbar sibling, filters rows through CSS display
 * markers and hides cells by index while leaving Vue's render tree intact.
 */

interface TableState {
  sync: () => void
  destroy: () => void
}

interface TableContext {
  table: HTMLTableElement
  autoId: string
  storageKey: string
  hidden: Set<number>
  query: string
  toolbar: HTMLDivElement | null
  searchInput: HTMLInputElement | null
  menu: HTMLDivElement | null
  headerSignature: string
  initialized: boolean
  syncing: boolean
}

interface ToolbarFlags {
  needSearch: boolean
  needColumns: boolean
  needCsv: boolean
}

const STATES = new WeakMap<HTMLTableElement, TableState>()
let nextId = 0

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (/^[=+\-@|%]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function downloadCsvFile(filename: string, headers: string[], rows: string[][]): void {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(','))
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function normalize(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function headerCellsOf(table: HTMLTableElement): HTMLTableCellElement[] {
  const row =
    table.tHead?.rows[0] ??
    (table.querySelector('thead tr') as HTMLTableRowElement | null)
  return row ? Array.from(row.cells) : []
}

function columnLabels(table: HTMLTableElement): string[] {
  return headerCellsOf(table).map(
    (header, index) => normalize(header.textContent) || `Column ${index + 1}`,
  )
}

function storageKeyFor(table: HTMLTableElement, explicit?: string): string {
  const headers = headerCellsOf(table).map((cell) => normalize(cell.textContent))
  const path = typeof window !== 'undefined' ? window.location.pathname : 'ssr'
  const key = explicit || `${path}:${headers.join('|')}`
  return `afc-table-cols:auto:${key}`
}

function readHidden(key: string): Set<number> {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((value): value is number => Number.isInteger(value))
        : [],
    )
  } catch {
    return new Set()
  }
}

function writeHidden(key: string, hidden: Set<number>): void {
  try {
    window.localStorage.setItem(key, JSON.stringify([...hidden]))
  } catch (error) {
    if (import.meta.dev) console.warn('Could not save table column choices', error)
  }
}

function isSearchInput(input: HTMLInputElement): boolean {
  if (input.hasAttribute('data-afc-auto')) return false
  const type = (input.getAttribute('type') ?? 'text').toLowerCase()
  if (type !== 'text' && type !== 'search') return false
  const hint =
    `${input.getAttribute('placeholder') ?? ''} ${input.getAttribute('aria-label') ?? ''}`.toLowerCase()
  return hint.includes('search') || hint.includes('filter')
}

function nearestSearchInput(table: HTMLTableElement): HTMLInputElement | null {
  let node: HTMLElement | null = table.parentElement
  for (let depth = 0; node && depth < 6; depth += 1, node = node.parentElement) {
    const found = Array.from(node.querySelectorAll('input')).find(isSearchInput)
    if (found) return found
    if (node.tagName === 'BODY') break
  }
  return null
}

function buttonMatches(button: HTMLButtonElement, pattern: RegExp): boolean {
  if (button.hasAttribute('data-afc-auto')) return false
  const text = normalize(
    `${button.textContent ?? ''} ${button.getAttribute('aria-label') ?? ''}`,
  )
  return pattern.test(text)
}

function hasNearbyButton(table: HTMLTableElement, pattern: RegExp): boolean {
  let node: HTMLElement | null = table.parentElement
  for (let depth = 0; node && depth < 6; depth += 1, node = node.parentElement) {
    const buttons = Array.from(node.querySelectorAll('button'))
    if (buttons.some((button) => buttonMatches(button, pattern))) return true
    if (node.tagName === 'BODY') break
  }
  return false
}

function applyColumns(table: HTMLTableElement, hidden: Set<number>): void {
  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr'))
  for (const row of rows) {
    Array.from(row.cells).forEach((cell, index) => {
      const shouldHide = hidden.has(index)
      if (shouldHide && cell.style.display !== 'none') {
        cell.dataset.afcAutoHidden = '1'
        cell.style.display = 'none'
      } else if (!shouldHide && cell.dataset.afcAutoHidden === '1') {
        cell.style.display = ''
        delete cell.dataset.afcAutoHidden
      }
    })
  }
}

function applyFilter(table: HTMLTableElement, query: string): void {
  const term = query.trim().toLowerCase()
  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr'))
  for (const row of rows) {
    const text = normalize(row.textContent).toLowerCase()
    const matches = !term || text.includes(term)
    if (!matches && row.style.display !== 'none') {
      row.dataset.afcAutoFiltered = '1'
      row.style.display = 'none'
    } else if (matches && row.dataset.afcAutoFiltered === '1') {
      row.style.display = ''
      delete row.dataset.afcAutoFiltered
    }
  }
}

function visibleRows(table: HTMLTableElement): HTMLTableRowElement[] {
  return Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr')).filter(
    (row) => row.style.display !== 'none' && !row.hidden,
  )
}

function visibleIndices(table: HTMLTableElement, hidden: Set<number>): number[] {
  return headerCellsOf(table)
    .map((_header, index) => index)
    .filter((index) => !hidden.has(index))
}

function exportCsv(table: HTMLTableElement, hidden: Set<number>): void {
  const headers = headerCellsOf(table)
  const indices = visibleIndices(table, hidden)
  const headerLabels = indices.map(
    (index) => normalize(headers[index]?.textContent) || `Column ${index + 1}`,
  )
  const rows = visibleRows(table)
    .map((row) => indices.map((index) => normalize(row.cells[index]?.textContent)))
    .filter((row) => row.some((cell) => cell !== ''))
  const route = (window.location.pathname || '/table')
    .replace(/^\//, '')
    .replace(/\//g, '-')
  const date = new Date().toISOString().slice(0, 10)
  downloadCsvFile(`${route || 'table'}-${date}.csv`, headerLabels, rows)
}

function resetColumns(ctx: TableContext): void {
  ctx.hidden.clear()
  writeHidden(ctx.storageKey, ctx.hidden)
  ctx.headerSignature = ''
  rebuildMenu(ctx)
  applyColumns(ctx.table, ctx.hidden)
}

function createColumnItem(
  ctx: TableContext,
  index: number,
  label: string,
): HTMLLabelElement {
  const item = document.createElement('label')
  item.className = 'afc-auto-table-col-item'
  const checkbox = document.createElement('input')
  checkbox.type = 'checkbox'
  checkbox.checked = !ctx.hidden.has(index)
  checkbox.setAttribute('aria-label', `Show ${label} column`)
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) ctx.hidden.delete(index)
    else ctx.hidden.add(index)
    writeHidden(ctx.storageKey, ctx.hidden)
    applyColumns(ctx.table, ctx.hidden)
  })
  const text = document.createElement('span')
  text.textContent = label
  item.append(checkbox, text)
  return item
}

function appendResetButton(ctx: TableContext, menuEl: HTMLDivElement): void {
  const reset = document.createElement('button')
  reset.type = 'button'
  reset.className = 'afc-auto-table-reset'
  reset.textContent = 'Reset columns'
  reset.addEventListener('click', () => resetColumns(ctx))
  menuEl.append(reset)
}

function rebuildMenu(ctx: TableContext): void {
  const menuEl = ctx.menu
  if (!menuEl) return
  const labels = columnLabels(ctx.table)
  const signature = labels.join('|')
  if (signature === ctx.headerSignature) return
  ctx.headerSignature = signature
  menuEl.replaceChildren()
  for (const index of [...ctx.hidden]) {
    if (index >= labels.length) ctx.hidden.delete(index)
  }
  labels.forEach((label, index) => {
    menuEl.append(createColumnItem(ctx, index, label))
  })
  appendResetButton(ctx, menuEl)
}

function createSearchInput(ctx: TableContext): HTMLInputElement {
  const input = document.createElement('input')
  input.type = 'search'
  input.className = 'afc-auto-table-search'
  input.placeholder = 'Filter rows…'
  input.setAttribute('aria-label', 'Filter table rows')
  input.setAttribute('data-afc-auto', ctx.autoId)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.preventDefault()
  })
  input.addEventListener('input', () => {
    ctx.query = input.value
    applyFilter(ctx.table, ctx.query)
  })
  return input
}

function createColumnsDetails(ctx: TableContext): HTMLDetailsElement {
  const details = document.createElement('details')
  details.className = 'afc-auto-table-columns'
  details.setAttribute('data-afc-auto', ctx.autoId)
  const summary = document.createElement('summary')
  summary.className = 'afc-auto-table-btn'
  summary.textContent = 'Columns'
  const menu = document.createElement('div')
  menu.className = 'afc-auto-table-menu'
  details.append(summary, menu)
  ctx.menu = menu
  ctx.headerSignature = ''
  rebuildMenu(ctx)
  return details
}

function createExportButton(ctx: TableContext): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'afc-auto-table-btn'
  button.textContent = 'Export CSV'
  button.setAttribute('data-afc-auto', ctx.autoId)
  button.setAttribute('data-afc-export', '1')
  button.addEventListener('click', () => exportCsv(ctx.table, ctx.hidden))
  return button
}

function populateToolbar(ctx: TableContext, flags: ToolbarFlags): void {
  const toolbar = document.createElement('div')
  toolbar.className = 'afc-auto-table-tools'
  toolbar.dataset.afcTableTools = '1'
  if (flags.needSearch) {
    ctx.searchInput = createSearchInput(ctx)
    toolbar.append(ctx.searchInput)
  }
  if (flags.needColumns) toolbar.append(createColumnsDetails(ctx))
  if (flags.needCsv) toolbar.append(createExportButton(ctx))
  ctx.toolbar = toolbar
}

function anchorFor(table: HTMLTableElement): HTMLElement {
  return (
    (table.closest('.overflow-x-auto, .overflow-auto') as HTMLElement | null) ?? table
  )
}

function ensureToolbar(ctx: TableContext): void {
  if (!ctx.initialized) {
    const needColumns = !hasNearbyButton(ctx.table, /columns/i)
    const needCsv = !hasNearbyButton(ctx.table, /export csv/i)
    const needSearch = !nearestSearchInput(ctx.table)
    if (needColumns || needCsv || needSearch) {
      populateToolbar(ctx, { needSearch, needColumns, needCsv })
    }
    ctx.initialized = true
  }
  if (!ctx.toolbar) return
  if (!ctx.toolbar.isConnected) {
    const anchor = anchorFor(ctx.table)
    anchor.parentElement?.insertBefore(ctx.toolbar, anchor)
  }
}

function syncState(ctx: TableContext): void {
  if (ctx.syncing) return
  ctx.syncing = true
  try {
    if (headerCellsOf(ctx.table).length === 0) return
    ensureToolbar(ctx)
    rebuildMenu(ctx)
    applyColumns(ctx.table, ctx.hidden)
    applyFilter(ctx.table, ctx.query)
  } finally {
    ctx.syncing = false
  }
}

function clearMarked(
  root: HTMLTableElement,
  selector: string,
  attribute: 'afcAutoHidden' | 'afcAutoFiltered',
): void {
  for (const node of Array.from(root.querySelectorAll<HTMLElement>(selector))) {
    node.style.display = ''
    if (attribute === 'afcAutoHidden') delete node.dataset.afcAutoHidden
    else delete node.dataset.afcAutoFiltered
  }
}

function destroyState(ctx: TableContext): void {
  ctx.toolbar?.remove()
  clearMarked(ctx.table, '[data-afc-auto-hidden="1"]', 'afcAutoHidden')
  clearMarked(ctx.table, 'tr[data-afc-auto-filtered="1"]', 'afcAutoFiltered')
}

function createState(table: HTMLTableElement, explicitKey?: string): TableState {
  const storageKey = storageKeyFor(table, explicitKey)
  const ctx: TableContext = {
    table,
    autoId: `afc-auto-table-${++nextId}`,
    storageKey,
    hidden: readHidden(storageKey),
    query: '',
    toolbar: null,
    searchInput: null,
    menu: null,
    headerSignature: '',
    initialized: false,
    syncing: false,
  }
  return {
    sync: () => syncState(ctx),
    destroy: () => destroyState(ctx),
  }
}

function shouldSkip(table: HTMLTableElement): boolean {
  if (table.classList.contains('sr-only')) return true
  return Boolean(table.closest('.sr-only, .print-sheet, [data-no-table-standard]'))
}

const tableStandard: Directive<HTMLTableElement, string | undefined> = {
  mounted(table, binding) {
    if (shouldSkip(table)) return
    const state = createState(table, binding.value)
    STATES.set(table, state)
    state.sync()
  },
  updated(table) {
    STATES.get(table)?.sync()
  },
  unmounted(table) {
    const state = STATES.get(table)
    if (!state) return
    state.destroy()
    STATES.delete(table)
  },
}

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.directive('table-standard', tableStandard)
})
