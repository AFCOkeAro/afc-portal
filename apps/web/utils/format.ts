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

/**
 * Contact links (board Dec 2026): a phone number is both a tel: call link
 * and — when valid — a wa.me WhatsApp deep link. They coexist as a number
 * (tap = call) plus a separate WhatsApp icon button (tap = chat).
 *
 * Normalization: digits only; a leading 0 (Nigerian local format) becomes
 * country code 234. Anything under 10 digits is not dialable.
 */
export function normalizePhoneDigits(phone: string | null | undefined): string | null {
  if (!phone) return null
  let digits = phone.replace(/[^0-9]/g, '')
  if (digits.startsWith('0')) digits = `234${digits.slice(1)}`
  return digits.length >= 10 ? digits : null
}

export function telHref(phone: string | null | undefined): string | null {
  const digits = normalizePhoneDigits(phone)
  return digits ? `tel:+${digits}` : null
}

export function whatsappHref(phone: string | null | undefined): string | null {
  const digits = normalizePhoneDigits(phone)
  return digits ? `https://wa.me/${digits}` : null
}

/**
 * Level label differentiating a department placement (board Dec 2026):
 * the same department title at area, zone and branch level reads
 * differently — e.g. "Branch · Oke Aro", "Zone · Oke Aro Zone", "Area".
 * A person leading at several levels carries one labelled row per level.
 */
export function departmentScopeLabel(row: {
  branch_name?: string | null
  zone_name?: string | null
  area_name?: string | null
}): string {
  if (row.branch_name) return `Branch · ${row.branch_name}`
  if (row.zone_name) return `Zone · ${row.zone_name}`
  if (row.area_name) return 'Area'
  return 'Area-wide'
}
