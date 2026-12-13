/**
 * Shared table tools (board Dec 2026): per-user column visibility with
 * localStorage persistence, and filtered-data CSV export.
 *
 * Column choices are a view preference (like dashboard layout), keyed by
 * page + user so one person's hidden columns never leak to another account
 * on a shared device. Export always goes through the page's normal scoped
 * API with the active filters, fetching every page — the downloaded file
 * is exactly the filtered set the caller can see, nothing more.
 */
import type { Paginated } from '~/types/portal'

export interface TableColumnDef<Row = Record<string, unknown>> {
  key: string
  label: string
  defaultVisible?: boolean
  /** CSV cell extractor; defaults to `row[key]`. */
  value?: (row: Row) => string | number | null | undefined
}

export function useColumnVisibility<Row = Record<string, unknown>>(
  pageKey: string,
  columns: TableColumnDef<Row>[],
) {
  const { user } = useAuth()
  const defaults = columns.filter((c) => c.defaultVisible !== false).map((c) => c.key)
  const visibleKeys = ref<string[]>([...defaults])
  const storageKey = computed(
    () => `afc-table-cols:${pageKey}:${user.value?.id ?? 'anon'}`,
  )

  onMounted(() => {
    try {
      const raw = localStorage.getItem(storageKey.value)
      if (!raw) return
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        visibleKeys.value = parsed.filter(
          (key): key is string =>
            typeof key === 'string' && columns.some((c) => c.key === key),
        )
      }
    } catch {
      // Corrupt/blocked storage: fall back to defaults, never break the page.
    }
  })

  watch(visibleKeys, (value: string[]) => {
    try {
      localStorage.setItem(storageKey.value, JSON.stringify(value))
    } catch {
      // Storage full/blocked: choices last for this visit only.
    }
  })

  function isVisible(key: string): boolean {
    return visibleKeys.value.includes(key)
  }

  function toggleColumn(key: string, checked: boolean): void {
    visibleKeys.value = checked
      ? [...new Set([...visibleKeys.value, key])]
      : visibleKeys.value.filter((k: string) => k !== key)
  }

  function resetColumns(): void {
    visibleKeys.value = [...defaults]
  }

  /** Visible defs in definition order (toggle order never re-sorts). */
  const orderedVisibleColumns = computed<TableColumnDef<Row>[]>(() =>
    columns.filter((c: TableColumnDef<Row>) => visibleKeys.value.includes(c.key)),
  )

  return { visibleKeys, orderedVisibleColumns, isVisible, toggleColumn, resetColumns }
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  let text = String(value)
  // Formula-injection guard for string cells (numbers stay numeric).
  if (typeof value === 'string' && /^[=+\-@|%]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Download rows as CSV with a header row. Client-side Blob; no server hit. */
export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): void {
  const lines = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(',')),
  ]
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Fetch every page of a filtered list (same query the table shows), capped
 * so an export can never loop unbounded. `fetchPage` receives the 1-based
 * page number and must request the page-size the caller passes via closure
 * if a fixed server limit applies.
 */
export async function fetchAllPages<T>(
  fetchPage: (page: number) => Promise<Paginated<T>>,
  maxRows = 10_000,
): Promise<T[]> {
  const all: T[] = []
  let page = 1
  for (;;) {
    const result = await fetchPage(page)
    all.push(...result.data)
    if (result.data.length === 0 || all.length >= result.meta.total) break
    if (all.length >= maxRows) break
    page += 1
  }
  return all.slice(0, maxRows)
}
