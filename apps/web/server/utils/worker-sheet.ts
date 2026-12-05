/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Church worker register on Google Sheets (read-only integration).
 *
 * The master worker roster lives in a link-shared Google Sheet. The portal
 * reads it anonymously (no credentials: the sheet is link-readable) and
 * caches rows in memory for 10 minutes. Matching stays surname + DOB, the
 * same rule as the people-table path — a sheet row never auto-links, it
 * only becomes a claim candidate the reviewer confirms.
 *
 * If the sheet cannot be reached the claim still lands for manual review
 * (people-table match only). Never throws.
 */

export const WORKER_SHEET_DOC_ID = '1UQBoU8ZhhC0_AA2qVDjp82uf2XNisAEQ'
export const WORKER_SHEET_GID = '1935558737'
const WORKER_SHEET_TTL_MS = 10 * 60 * 1000

export interface WorkerSheetRow {
  wid: string
  surname: string
  firstName: string
  otherName: string
  sex: string
  branch: string
  /** ISO date (YYYY-MM-DD) or '' when the cell is not a real date. */
  birthdate: string
  marital: string
  phone: string
  email: string
  occupation: string
  nextOfKin: string
  nokPhone: string
  address: string
  roles: {
    pastor: string
    minister: string
    teacher: string
    chorister: string
    usher: string
    avs: string
    altarWorker: string
  }
  ordained: string
  credentials: string
  retired: string
  status: string
}

let cached: { at: number; rows: WorkerSheetRow[] } | null = null

function sheetUrl(): string {
  return (
    `https://docs.google.com/spreadsheets/d/${WORKER_SHEET_DOC_ID}` +
    `/gviz/tqx?out:json&gid=${WORKER_SHEET_GID}`
  )
}

/** Parse one gviz `Date(y,m,d)` cell (months are 0-based) to ISO, else ''. */
export function sheetDateToIso(cell: unknown): string {
  if (typeof cell === 'string') {
    const trimmed = cell.trim()
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10)
    return ''
  }
  if (cell && typeof cell === 'object') {
    const raw = String((cell as { v?: unknown }).v ?? '')
    const match = /^Date\((\d+),(\d+),(\d+)\)/.exec(raw)
    if (!match) return ''
    const year = Number(match[1])
    const month = Number(match[2]) + 1
    const day = Number(match[3])
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      !Number.isInteger(day) ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    )
      return ''
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const check = new Date(`${iso}T00:00:00Z`)
    if (
      Number.isNaN(check.getTime()) ||
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day
    )
      return ''
    return iso
  }
  return ''
}

/** Cell display text: formatted value wins, else the raw value. */
function cellText(cell: unknown): string {
  if (cell === null || cell === undefined) return ''
  if (typeof cell === 'string' || typeof cell === 'number') return String(cell)
  if (typeof cell === 'object') {
    const { f, v } = cell as { f?: unknown; v?: unknown }
    if (typeof f === 'string' && f.trim() !== '') return f.trim()
    if (typeof v === 'string' || typeof v === 'number') return String(v)
  }
  return ''
}

/**
 * Parse a gviz JSON response into worker rows. Columns resolve by header
 * label (case-insensitive), so sheet column moves do not break the import.
 */
export function parseWorkerSheet(payload: unknown): WorkerSheetRow[] {
  const table = (payload as { table?: { cols?: unknown[]; rows?: unknown[] } })?.table
  if (!table || !Array.isArray(table.cols) || !Array.isArray(table.rows)) return []
  const labels = table.cols.map((col) =>
    String((col as { label?: unknown })?.label ?? '')
      .trim()
      .toUpperCase(),
  )
  const at = (cells: unknown[], label: string): unknown => {
    const index = labels.indexOf(label)
    if (index < 0 || !Array.isArray(cells)) return null
    const cell = (cells as Array<{ v?: unknown; f?: unknown }>)[index]
    return cell ?? null
  }
  const rows: WorkerSheetRow[] = []
  for (const row of table.rows as Array<{ c?: unknown[] }>) {
    const cells = row?.c ?? []
    const surname = cellText(at(cells, 'SURNAME'))
    if (!surname) continue
    rows.push({
      wid: cellText(at(cells, 'WID')),
      surname,
      firstName: cellText(at(cells, 'FIRST NAME')),
      otherName: cellText(at(cells, 'OTHER NAME')),
      sex: cellText(at(cells, 'SEX')),
      branch: cellText(at(cells, 'BRANCH')),
      birthdate: sheetDateToIso(at(cells, 'BIRTHDATE')),
      marital: cellText(at(cells, 'MARITAL')),
      phone: cellText(at(cells, 'PHONE')),
      email: cellText(at(cells, 'EMAIL')),
      occupation: cellText(at(cells, 'OCCUPATION')),
      nextOfKin: cellText(at(cells, 'NEXT OF KIN')),
      nokPhone: cellText(at(cells, 'NOK PHONE')),
      address: cellText(at(cells, 'HOME ADDRESS')),
      roles: {
        pastor: cellText(at(cells, 'PASTOR')),
        minister: cellText(at(cells, 'MINISTER')),
        teacher: cellText(at(cells, 'TEACHER')),
        chorister: cellText(at(cells, 'CHORISTER')),
        usher: cellText(at(cells, 'USHER')),
        avs: cellText(at(cells, 'AVS')),
        altarWorker: cellText(at(cells, 'ALTAR WORKER')),
      },
      ordained: cellText(at(cells, 'ORDAINED')),
      credentials: cellText(at(cells, 'CREDENTIALS')),
      retired: cellText(at(cells, 'RETIRED')),
      status: cellText(at(cells, 'STATUS')),
    })
  }
  return rows
}

function unwrapGviz(text: string): unknown | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

/**
 * Fetch + cache the register. Best-effort: a fetch or parse failure yields
 * an empty list (callers fall back to people-table matching), never a throw.
 */
export async function fetchWorkerSheetRows(force = false): Promise<WorkerSheetRow[]> {
  try {
    if (!force && cached && Date.now() - cached.at < WORKER_SHEET_TTL_MS)
      return cached.rows
    const text = await ($fetch as any)(sheetUrl(), { responseType: 'text' }).catch(
      () => null,
    )
    if (typeof text !== 'string' || text === '') {
      if (cached) return cached.rows
      return []
    }
    const payload = unwrapGviz(text)
    if (!payload) {
      if (cached) return cached.rows
      return []
    }
    cached = { at: Date.now(), rows: parseWorkerSheet(payload) }
    return cached.rows
  } catch {
    if (cached) return cached.rows
    return []
  }
}

/** Exact surname + DOB match over sheet rows (same rule as people). */
export function matchWorkerSheet(
  rows: readonly WorkerSheetRow[],
  surname: string,
  dateOfBirth: string,
): WorkerSheetRow[] {
  const key = surname.trim().toLowerCase()
  const dob = String(dateOfBirth ?? '').slice(0, 10)
  if (!key || !dob) return []
  return rows.filter(
    (row) => row.surname.trim().toLowerCase() === key && row.birthdate === dob,
  )
}

/** Sheet SEX → portal gender enum, else null. */
export function sheetSexToGender(value: string): 'male' | 'female' | null {
  const v = value.trim().toLowerCase()
  if (v === 'male' || v === 'm') return 'male'
  if (v === 'female' || v === 'f') return 'female'
  return null
}

/** Sheet MARITAL → portal marital_status enum, else null. */
export function sheetMaritalToStatus(value: string): string | null {
  const v = value.trim().toLowerCase()
  if (v === 'single') return 'single'
  if (v === 'married') return 'married'
  if (v === 'widow' || v === 'widower' || v === 'widowed') return 'widowed'
  if (v === 'divorced') return 'divorced'
  if (v === 'separated') return 'separated'
  return null
}

/**
 * Sheet phone → E.164-ish. Sheet cells hold bare local numbers
 * (e.g. 8025393569); a 10-digit 7/8/9-start becomes +234…, an 11-digit
 * 0-start becomes +234…; anything else passes through trimmed for the
 * reviewer to see. Empty stays empty.
 */
export function normalizeSheetPhone(value: string): string {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (digits === '') return ''
  if (digits.length === 10 && /^[789]/.test(digits)) return `+234${digits}`
  if (digits.length === 11 && digits.startsWith('0')) return `+234${digits.slice(1)}`
  if (digits.length === 13 && digits.startsWith('234')) return `+${digits}`
  if (digits.length > 13) return `+${digits.slice(-13)}`
  return String(value ?? '').trim()
}

/** Sheet email, kept only when it looks like an address. */
export function normalizeSheetEmail(value: string): string {
  const email = String(value ?? '')
    .trim()
    .toLowerCase()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email
  return ''
}

/** Display name for review lists and the worker-facing match card. */
export function workerSheetDisplayName(
  row: Pick<WorkerSheetRow, 'firstName' | 'surname' | 'otherName'>,
): string {
  return `${row.firstName ?? ''} ${row.otherName ?? ''} ${row.surname ?? ''}`
    .replace(/\s+/g, ' ')
    .trim()
}

/** Human service lines for review, e.g. ["Usher (2021)", "Teacher (2020)"]. */
export function workerSheetRoles(row: Pick<WorkerSheetRow, 'roles'>): string[] {
  const labels: Array<[string, string]> = [
    ['Pastor', row.roles.pastor],
    ['Minister', row.roles.minister],
    ['Teacher', row.roles.teacher],
    ['Chorister', row.roles.chorister],
    ['Usher', row.roles.usher],
    ['AVS', row.roles.avs],
    ['Altar Worker', row.roles.altarWorker],
  ]
  return labels
    .filter(([, year]) => year.trim() !== '')
    .map(([label, year]) =>
      /^\d{4}$/.test(year.trim()) ? `${label} (${year.trim()})` : label,
    )
}
