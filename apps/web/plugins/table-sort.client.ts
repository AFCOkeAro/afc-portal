/**
 * Automatic client-side sorting for every plain HTML table in the portal.
 * Headers that already own a sort button (SortableTh) are skipped.
 */
function cellSortValue(text: string): number | string {
  const raw = text.replace(/\s+/g, ' ').trim()
  const numeric = raw.replace(/[₦$€£,\s]/g, '').replace(/^\((.*)\)$/, '-$1')
  if (/^-?\d+(\.\d+)?%?$/.test(numeric)) return Number.parseFloat(numeric)
  return raw.toLowerCase()
}

function sortTableByHeader(th: HTMLTableCellElement): void {
  if (th.dataset.noSort !== undefined) return
  if (th.querySelector('button, a, input, select, textarea')) return
  if (!th.closest('table') || !th.innerText.trim()) return
  const table = th.closest('table') as HTMLTableElement
  if (table.dataset.noSort !== undefined) return
  const tbody = table.tBodies[0] ?? table.querySelector('tbody')
  if (!tbody) return
  const rows = Array.from(tbody.rows)
  if (rows.length < 2) return
  const index = th.cellIndex
  const direction =
    th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending'
  for (const other of Array.from(table.querySelectorAll('th'))) {
    if (other !== th) other.removeAttribute('aria-sort')
  }
  th.setAttribute('aria-sort', direction)
  const sorted = [...rows].sort((a, b) => {
    const av = cellSortValue(a.cells[index]?.innerText ?? '')
    const bv = cellSortValue(b.cells[index]?.innerText ?? '')
    let result: number
    if (typeof av === 'number' && typeof bv === 'number') result = av - bv
    else result = String(av).localeCompare(String(bv), undefined, { numeric: true })
    return direction === 'ascending' ? result : -result
  })
  for (const row of sorted) tbody.appendChild(row)
}

export default defineNuxtPlugin(() => {
  if (document.getElementById('afc-table-sort-style')) return
  const style = document.createElement('style')
  style.id = 'afc-table-sort-style'
  style.textContent = `
    th:not(:has(button, a, input, select, textarea)):not([data-no-sort]) { cursor: pointer; }
    th[aria-sort="ascending"]::after { content: " ▲"; font-size: 0.65em; opacity: 0.55; }
    th[aria-sort="descending"]::after { content: " ▼"; font-size: 0.65em; opacity: 0.55; }
  `
  document.head.appendChild(style)
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null
    const th = target?.closest('th') as HTMLTableCellElement | null
    if (!th) return
    sortTableByHeader(th)
  })
})
