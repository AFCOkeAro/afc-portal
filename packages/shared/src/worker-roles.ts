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

/** Build the stored label for one office: 'Teacher (2019)', or 'Usher' with no usable year. */
export function formatWorkerRoleLabel(role: string, yearCell: string): string {
  const year = yearCell.trim()
  return /^\d{4}$/.test(year) ? `${role} (${year})` : role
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
