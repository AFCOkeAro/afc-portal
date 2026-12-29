/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Church worker register on Google Sheets (read-only integration).
 *
 * The master worker roster is a link-shared Google Sheet. The portal reads
 * it anonymously — no credentials: the sheet is link-readable — through the
 * CSV export endpoint (the gviz JSON endpoint answers datacenter egress
 * with a consent page, while the export endpoint serves the file). Rows are
 * cached in memory for 10 minutes. Matching stays surname + DOB: a sheet
 * row never auto-links, it only becomes a claim candidate the reviewer
 * confirms.
 *
 * If the sheet cannot be reached the claim still lands for manual review
 * (people-table match only). Never throws.
 */

export const WORKER_SHEET_DOC_ID = '1UQBoU8ZhhC0_AA2qVDjp82uf2XNisAEQ' // skylos: ignore[SKY-S101] public link-shared Google Sheet document ID, not a secret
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
    `/export?format=csv&gid=${WORKER_SHEET_GID}`
  )
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}

/**
 * Sheet display dates look like `24-Jun-83` (two-digit year). The roster
 * spans roughly 1935–2011, so years at or below (current 2-digit year + 1)
 * land in the 2000s and the rest in the 1900s. Invalid dates yield ''.
 */
export function sheetDateToIso(value: string): string {
  const trimmed = String(value ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10)
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{2})$/.exec(trimmed)
  if (!match) return ''
  const day = Number(match[1])
  const month = MONTHS[String(match[2]).toLowerCase()] ?? 0
  const pivot = Number(String(new Date().getFullYear()).slice(2)) + 1
  const year =
    Number(match[3]) <= pivot ? 2000 + Number(match[3]) : 1900 + Number(match[3])
  if (!day || !month || day < 1 || day > 31) return ''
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

/** Minimal RFC-4180 reader: quoted fields, doubled-quote escapes, CRLF. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let i = 0
  const pushField = () => {
    row.push(field)
    field = ''
  }
  const pushRow = () => {
    rows.push(row)
    row = []
  }
  while (i < text.length) {
    const char = text[i]!
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i += 1
        continue
      }
      field += char
      i += 1
      continue
    }
    if (char === '"') {
      quoted = true
      i += 1
      continue
    }
    if (char === ',') {
      pushField()
      i += 1
      continue
    }
    if (char === '\n') {
      pushField()
      pushRow()
      i += 1
      continue
    }
    if (char === '\r') {
      i += 1
      continue
    }
    field += char
    i += 1
  }
  pushField()
  if (row.length > 1 || (row.length === 1 && row[0] !== '')) pushRow()
  return rows
}

/**
 * Parse the exported CSV into worker rows. Columns resolve by header label
 * (case-insensitive), so sheet column moves do not break the import.
 */
export function parseWorkerSheetCsv(text: string): WorkerSheetRow[] {
  const records = parseCsv(text.replace(/^\uFEFF/, ''))
  if (records.length < 2) return []
  const labels = (records[0] ?? []).map((header) => header.trim().toUpperCase())
  const at = (cells: string[], label: string): string => {
    const index = labels.indexOf(label)
    if (index < 0) return ''
    return (cells[index] ?? '').trim()
  }
  const rows: WorkerSheetRow[] = []
  for (const cells of records.slice(1)) {
    const surname = at(cells, 'SURNAME')
    if (!surname) continue
    rows.push({
      wid: at(cells, 'WID'),
      surname,
      firstName: at(cells, 'FIRST NAME'),
      otherName: at(cells, 'OTHER NAME'),
      sex: at(cells, 'SEX'),
      branch: at(cells, 'BRANCH'),
      birthdate: sheetDateToIso(at(cells, 'BIRTHDATE')),
      marital: at(cells, 'MARITAL'),
      phone: at(cells, 'PHONE'),
      email: at(cells, 'EMAIL'),
      occupation: at(cells, 'OCCUPATION'),
      nextOfKin: at(cells, 'NEXT OF KIN'),
      nokPhone: at(cells, 'NOK PHONE'),
      address: at(cells, 'HOME ADDRESS'),
      roles: {
        pastor: at(cells, 'PASTOR'),
        minister: at(cells, 'MINISTER'),
        teacher: at(cells, 'TEACHER'),
        chorister: at(cells, 'CHORISTER'),
        usher: at(cells, 'USHER'),
        avs: at(cells, 'AVS'),
        altarWorker: at(cells, 'ALTAR WORKER'),
      },
      ordained: at(cells, 'ORDAINED'),
      credentials: at(cells, 'CREDENTIALS'),
      retired: at(cells, 'RETIRED'),
      status: at(cells, 'STATUS'),
    })
  }
  return rows
}

/**
 * Fetch + cache the register. Best-effort: a fetch or parse failure yields
 * the last good snapshot, else an empty list (callers fall back to the
 * people-table match), never a throw.
 */
export async function fetchWorkerSheetRows(force = false): Promise<WorkerSheetRow[]> {
  try {
    if (!force && cached && Date.now() - cached.at < WORKER_SHEET_TTL_MS)
      return cached.rows
    const text = await ($fetch as any)(sheetUrl(), { responseType: 'text' }).catch(
      () => null,
    )
    if (
      typeof text !== 'string' ||
      text === '' ||
      text.charCodeAt(0) === 60 /* '<' = consent/error page */
    ) {
      if (cached) return cached.rows
      return []
    }
    const rows = parseWorkerSheetCsv(text)
    if (rows.length === 0) {
      if (cached) return cached.rows
      return []
    }
    cached = { at: Date.now(), rows }
    return rows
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

/**
 * Credential standing for ordained offices (ministers, pastors, overseers).
 * The Credentials year is the issue year and it lapses 5 years later: a
 * 2021 credential is good through 2026 and expired from 2027. Returns the
 * expiry year plus the standing, or null when no usable year is present.
 */
export interface CredentialStanding {
  issued: number
  expires: number
  standing: 'valid' | 'expiring' | 'expired'
}

export function credentialStanding(
  credentials: string,
  referenceYear: number = new Date().getFullYear(),
): CredentialStanding | null {
  const match = /(\d{4})/.exec(String(credentials ?? ''))
  if (!match) return null
  const issued = Number(match[1])
  if (!Number.isInteger(issued) || issued < 1950 || issued > referenceYear + 1)
    return null
  const expires = issued + 5
  return {
    issued,
    expires,
    standing:
      referenceYear > expires
        ? 'expired'
        : referenceYear === expires
          ? 'expiring'
          : 'valid',
  }
}
