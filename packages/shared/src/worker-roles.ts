/**
 * Worker department labels (church register offices + appointment year).
 *
 * The register records each worker's offices as role columns holding the
 * appointment year; the portal stores them verbatim as display strings in
 * people.worker_roles (migration 0136), e.g. 'Teacher (2019)', or the bare
 * role ('Usher') when the cell holds no 4-digit year. One formatter and
 * one parser live here so the sheet import, the claim-approval stamp, the
 * backfill and the person-profile section all agree on the shape.
 */

/** Standard church register offices seeded from the worker sheet columns. */
export const STANDARD_WORKER_ROLES = [
  'Pastor',
  'Minister',
  'Teacher',
  'Chorister',
  'Usher',
  'AVS',
  'Altar Worker',
] as const
export type StandardWorkerRole = (typeof STANDARD_WORKER_ROLES)[number]

/** Build the stored label for one office: 'Teacher (2019)', or 'Usher' with no usable year. */
export function formatWorkerRoleLabel(role: string, yearCell: string): string {
  const year = yearCell.trim()
  return /^\d{4}$/.test(year) ? `${role} (${year})` : role
}

/**
 * Worker-role labels that have no four-digit appointment year attached,
 * e.g. ['Teacher', 'Usher (2019)'] -> ['Teacher']. Used to flag incomplete
 * worker offices on profiles, lists and claim review.
 */
export function workerRoleLabelsWithoutYear(labels: unknown): string[] {
  if (!Array.isArray(labels)) return []
  return labels
    .map((label) => String(label ?? '').trim())
    .filter((label) => label !== '' && parseWorkerRoleLabel(label).year === null)
}

/** Split a stored label back into office + appointment year (null when bare). */
export function parseWorkerRoleLabel(label: string): {
  role: string
  year: number | null
} {
  const match = /^(.*)\s\((\d{4})\)\s*$/.exec(label.trim())
  if (!match) return { role: label.trim(), year: null }
  return { role: (match[1] ?? '').trim(), year: Number(match[2]) }
}

/**
 * Postgres array literal for a text[] column.
 *
 * Directus passes a JSON array through as the string '["a"]', which
 * Postgres rejects as a malformed array literal — writes must send the
 * '{a,b}' shape instead. Reads come back as real arrays and need no
 * handling. Elements are always double-quoted with backslash escapes so
 * values carrying quotes or backslashes round-trip exactly.
 */
export function toPostgresTextArray(values: string[]): string {
  const cell = (value: string): string =>
    `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  return `{${values.map(cell).join(',')}}`
}

const WORKER_ROLE_TEXT = /^[A-Za-z][A-Za-z0-9 &/'-]{0,39}$/

/**
 * Validate and canonicalise admin-supplied worker offices. Accepts an array of
 * labels like 'Teacher (2019)' or bare 'Usher'; returns null on any bad entry.
 */
export function normalizeWorkerRoleLabels(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null
  if (raw.length > 20) return null
  const maxYear = new Date().getFullYear() + 1
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') return null
    const parsed = parseWorkerRoleLabel(entry.trim().replace(/\s+/g, ' '))
    const text = parsed.role.trim()
    const canonical =
      STANDARD_WORKER_ROLES.find((role) => role.toLowerCase() === text.toLowerCase()) ??
      text
    if (!WORKER_ROLE_TEXT.test(canonical)) return null
    if (parsed.year !== null && (parsed.year < 1900 || parsed.year > maxYear)) return null
    const label = formatWorkerRoleLabel(
      canonical,
      parsed.year === null ? '' : String(parsed.year),
    )
    if (!seen.has(label)) {
      seen.add(label)
      out.push(label)
    }
  }
  return out
}
