/** Render helpers for the real finance module (batch 80). */
export function formatNaira(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  return `₦${amount.toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatSignedNaira(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${formatNaira(Math.abs(value))}`
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${(value * 100).toFixed(1)}%`
}

export function monthInputToDate(value: string): string {
  return /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value
}

export function dateToMonthInput(value: string | null | undefined): string {
  return typeof value === 'string' ? value.slice(0, 7) : ''
}
