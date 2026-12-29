/** Shared badge designer layout types and token helpers (AFC-1476). */
export const BADGE_ALIGNS = ['left', 'center', 'right'] as const
export const BADGE_FONT_FAMILIES = ['sans', 'serif', 'mono'] as const

export type BadgeAlign = (typeof BADGE_ALIGNS)[number]
export type BadgeFontFamily = (typeof BADGE_FONT_FAMILIES)[number]

export interface BadgeExtraLine {
  text: string
  x_mm: number
  y_mm: number
  width_mm: number
  font_size_mm: number
  align: BadgeAlign
  font_family: BadgeFontFamily
  bold: boolean
}

export const BADGE_TOKEN_NAMES = [
  'event_name',
  'name',
  'ticket_code',
  'branch',
  'team',
  'category',
  'room_code',
  'room_name',
] as const

export const DEFAULT_BADGE_TEMPLATE = {
  label_width_mm: 60,
  label_height_mm: 40,
  qr_x_mm: 3,
  qr_y_mm: 9,
  qr_cell: 6,
  name_x_mm: 27,
  name_y_mm: 18,
  name_font: '3',
  name_font_family: 'sans' as BadgeFontFamily,
  name_bold: true,
  show_event: true,
  show_name: true,
  show_qr: true,
  show_code: true,
  show_branch: true,
  show_team: true,
  show_category: true,
  show_room: true,
  extra_lines: [] as BadgeExtraLine[],
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

/** Normalise stored/query custom lines into the typed layout array. */
export function normalizeBadgeExtraLines(value: unknown): BadgeExtraLine[] {
  let source: unknown = value
  if (typeof source === 'string' && source.trim()) {
    try {
      source = JSON.parse(source)
    } catch {
      return []
    }
  }
  if (!Array.isArray(source)) return []
  return source
    .filter(
      (row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object',
    )
    .slice(0, 40)
    .map((row) => ({
      text: String(row.text ?? '').slice(0, 160),
      x_mm: clampNumber(row.x_mm, 0, 145, 0),
      y_mm: clampNumber(row.y_mm, 0, 145, 0),
      width_mm: clampNumber(row.width_mm, 1, 150, 32),
      font_size_mm: clampNumber(row.font_size_mm, 1, 20, 2.8),
      align: (BADGE_ALIGNS as readonly string[]).includes(String(row.align))
        ? (String(row.align) as BadgeAlign)
        : 'left',
      font_family: (BADGE_FONT_FAMILIES as readonly string[]).includes(
        String(row.font_family),
      )
        ? (String(row.font_family) as BadgeFontFamily)
        : 'sans',
      bold: row.bold === true,
    }))
}

/** Join the room name/code for a badge line, avoiding a duplicated code. */
export function formatBadgeRoom(
  roomCode?: string | null,
  roomName?: string | null,
): string {
  const name = String(roomName ?? '').trim()
  const code = String(roomCode ?? '').trim()
  if (!name && !code) return ''
  if (name && code && !name.toLowerCase().includes(code.toLowerCase())) {
    return `${name} (${code})`
  }
  return name || code
}

/** Expand {token} placeholders in a custom line, removing dangling separators. */
export function expandBadgeTokens(
  template: string,
  values: Record<string, string | null | undefined>,
): string {
  const tokenPattern = new RegExp(`\\{\\s*(${BADGE_TOKEN_NAMES.join('|')})\\s*\\}`, 'g')
  const out = String(template ?? '').replace(tokenPattern, (_match, key: string) =>
    String(values[key] ?? '').trim(),
  )
  return out
    .replace(/\s*([•,|/])\s*(?=[•,|/]|$)/g, '')
    .replace(/^\s*([•,|/]\s*)+/, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
}
