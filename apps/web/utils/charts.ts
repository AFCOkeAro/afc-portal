/**
 * Shared chart palette and formatters (hub dashboards).
 *
 * Dependency-free SVG charts all draw from this palette so every dashboard
 * speaks the same colour language in light and dark mode. Colours are vivid
 * but dark-mode safe (400-level hues read on both surfaces).
 */
export const CHART_COLORS = {
  blue: '#38bdf8',
  green: '#34d399',
  amber: '#fbbf24',
  rose: '#fb7185',
  violet: '#a78bfa',
  teal: '#2dd4bf',
  slate: '#94a3b8',
  indigo: '#818cf8',
} as const

export type ChartAccent = keyof typeof CHART_COLORS

export const CHART_ORDER: ChartAccent[] = [
  'blue',
  'green',
  'amber',
  'rose',
  'violet',
  'teal',
  'indigo',
  'slate',
]

export function chartColor(index: number, accent?: ChartAccent): string {
  if (accent) return CHART_COLORS[accent]
  return CHART_COLORS[CHART_ORDER[index % CHART_ORDER.length] ?? 'slate']
}

export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '—'
  if (Math.abs(value) >= 1000) {
    const str = (value / 1000).toFixed(1).replace(/\.0$/, '')
    return `${str}k`
  }
  return String(value)
}
