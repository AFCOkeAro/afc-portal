/**
 * Shared number/percent formatting (board conventions, Dec 2026).
 *
 * - Figures in the thousands carry comma separators (en-US), 2dp money.
 * - Deltas show the absolute difference AND the percent up/down.
 */
export function formatInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return Math.round(value).toLocaleString('en-US')
}

export function formatMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatDelta(current: number | null, prior: number | null): string {
  if (current === null || prior === null) return '—'
  const diff = current - prior
  if (prior === 0) {
    return diff === 0 ? 'No change' : `+${formatInt(diff)} (n/a %)`
  }
  const pct = (diff / prior) * 100
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : ''
  return `${sign}${formatInt(Math.abs(diff)).replace(/^/, diff > 0 ? '' : '')} (${sign}${Math.abs(pct).toFixed(1)}%)`
}
