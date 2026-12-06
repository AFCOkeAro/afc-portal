/* eslint-disable @typescript-eslint/no-explicit-any */
import { createSign, randomUUID } from 'node:crypto'
import { WORKER_SHEET_DOC_ID, WORKER_SHEET_GID } from './worker-sheet'

/**
 * Worker register write-back (board directive 2026-12-06).
 *
 * The master roster is matched read-only; this module writes the claim
 * outcome back into the sheet so the office sees it where they already
 * work. Columns AB ("PORTAL CLAIM") and AC ("PORTAL UPDATED") are the only
 * cells ever written; headers are created only when both are empty.
 *
 * Credentials: a Google service-account JSON key, passed as separate env
 * vars (client email + private key). Absent credentials = read-only mode:
 * every entry point returns `{ written: false, reason: 'unconfigured' }`
 * and the claim flow proceeds exactly as before. Nothing here throws —
 * a Sheets failure is logged by the caller, never a 500 over a claim.
 */

export interface SheetsWriteConfig {
  clientEmail: string
  privateKey: string
  spreadsheetId: string
  tabGid: string
  /** Target columns for claim status, e.g. "AB:AC". Unset = read-only. */
  statusColumns: string | null
}

export function resolveSheetsWriteConfig(
  event: Parameters<typeof useRuntimeConfig>[0],
): SheetsWriteConfig | null {
  const config = useRuntimeConfig(event)
  const clientEmail = String(config.googleSheetsClientEmail ?? '').trim()
  const privateKey = String(config.googleSheetsPrivateKey ?? '')
    .replace(/\\n/g, '\n')
    .trim()
  if (!clientEmail || !privateKey) return null
  return {
    clientEmail,
    privateKey,
    spreadsheetId:
      String(config.googleSheetsSpreadsheetId ?? '').trim() || WORKER_SHEET_DOC_ID,
    tabGid: String(config.googleSheetsTabGid ?? '').trim() || WORKER_SHEET_GID,
    statusColumns: parseStatusColumns(config.googleSheetsStatusColumns),
  }
}

/** Status cell text: stable strings the review UI also quotes. */
export function claimStatusCell(
  status: 'pending' | 'approved' | 'rejected',
  dateISO: string,
): string {
  return `${status.toUpperCase()} ${dateISO.slice(0, 10)}`
}

/** Parse an "AB:AC" column pair; null when malformed. */
export function parseStatusColumns(value: unknown): string | null {
  const text = String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
  if (!/^[A-Z]+:[A-Z]+$/.test(text)) return null
  const [start, end] = text.split(':')
  if (!start || !end || start >= end) return null
  return `${start}:${end}`
}

/** A1 range covering the given row in the given columns, e.g. `{title}!AB5:AC5`. */
export function claimStatusRange(
  tabTitle: string,
  rowNumber: number,
  columns: string,
): string {
  const title =
    tabTitle.includes(' ') || /[^A-Za-z0-9_]/.test(tabTitle) ? `'${tabTitle}'` : tabTitle
  const [start, end] = columns.split(':')
  return `${title}!${start}${rowNumber}:${end}${rowNumber}`
}

/** 1-based sheet row number for a WID in a column-A values response. */
export function findWidRow(values: unknown, wid: string): number | null {
  if (!Array.isArray(values)) return null
  const index = values.findIndex(
    (row) => Array.isArray(row) && String(row[0] ?? '').trim() === wid,
  )
  return index < 0 ? null : index + 1
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

let cachedToken: { token: string; at: number } | null = null
let cachedTabTitle: { gid: string; title: string; at: number } | null = null

async function serviceAccountToken(config: SheetsWriteConfig): Promise<string | null> {
  try {
    if (cachedToken && Date.now() - cachedToken.at < 50 * 60 * 1000)
      return cachedToken.token
    const now = Math.floor(Date.now() / 1000)
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
    const claim = base64Url(
      JSON.stringify({
        iss: config.clientEmail,
        scope: 'https://www.googleapis.com/auth/spreadsheets',
        aud: 'https://oauth2.googleapis.com/token',
        exp: now + 3600,
        iat: now,
        jti: randomUUID(),
      }),
    )
    const signer = createSign('RSA-SHA256')
    signer.update(`${header}.${claim}`)
    const signature = base64Url(signer.sign(config.privateKey))
    const response = await ($fetch as any)('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claim}.${signature}`,
      }),
    }).catch(() => null)
    const token = response?.access_token ? String(response.access_token) : ''
    if (!token) return null
    cachedToken = { token, at: Date.now() }
    return token
  } catch {
    return null
  }
}

async function sheetsApi(
  token: string,
  path: string,
  options: { method?: string; body?: unknown; query?: Record<string, string> } = {},
): Promise<any> {
  const query = options.query ? `?${new URLSearchParams(options.query).toString()}` : ''
  return ($fetch as any)(
    `https://sheets.googleapis.com/v4/spreadsheets/${path}${query}`,
    {
      method: options.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}` },
      ...(options.body !== undefined ? { body: options.body } : {}),
    },
  )
}

async function resolveTabTitle(
  token: string,
  spreadsheetId: string,
  gid: string,
): Promise<string | null> {
  try {
    if (
      cachedTabTitle &&
      cachedTabTitle.gid === gid &&
      Date.now() - cachedTabTitle.at < 24 * 60 * 60 * 1000
    ) {
      return cachedTabTitle.title
    }
    const meta = await sheetsApi(token, spreadsheetId, {
      query: { fields: 'sheets.properties' },
    }).catch(() => null)
    const sheets = meta?.sheets ?? []
    const match = sheets.find(
      (entry: any) => String(entry?.properties?.sheetId ?? '') === String(gid),
    )
    const title = match?.properties?.title ? String(match.properties.title) : null
    if (title) cachedTabTitle = { gid, title, at: Date.now() }
    return title
  } catch {
    return cachedTabTitle?.gid === gid ? cachedTabTitle.title : null
  }
}

export interface SheetWriteResult {
  written: boolean
  reason:
    | 'unconfigured'
    | 'no-target-columns'
    | 'no-auth'
    | 'no-tab'
    | 'not-found'
    | 'failed'
    | 'ok'
}

/**
 * Record one claim outcome on its sheet row (matched by WID in column A).
 * Writes into the configured target columns (e.g. "AB:AC"), creating the
 * `PORTAL CLAIM` / `PORTAL UPDATED` headers only when both are empty.
 * Without configured columns the call resolves `no-target-columns` and
 * writes nothing — the portal never invents columns on the office sheet.
 * Best-effort: resolves to a reason, never throws.
 */
export async function recordSheetClaimStatus(
  event: Parameters<typeof useRuntimeConfig>[0],
  input: { wid: string; status: 'pending' | 'approved' | 'rejected'; dateISO?: string },
): Promise<SheetWriteResult> {
  try {
    const config = resolveSheetsWriteConfig(event)
    if (!config) return { written: false, reason: 'unconfigured' }
    const token = await serviceAccountToken(config)
    if (!token) return { written: false, reason: 'no-auth' }
    if (!config.statusColumns) return { written: false, reason: 'no-target-columns' }
    const [statusStart, statusEnd] = config.statusColumns.split(':') as [string, string]
    const title = await resolveTabTitle(token, config.spreadsheetId, config.tabGid)
    if (!title) return { written: false, reason: 'no-tab' }
    const column = await sheetsApi(
      token,
      `${config.spreadsheetId}/values/${encodeURIComponent(title)}!A2:A`,
      {
        query: { majorDimension: 'ROWS' },
      },
    ).catch(() => null)
    const rowNumber = findWidRow(column?.values, input.wid)
    if (!rowNumber) return { written: false, reason: 'not-found' }
    // One-time header labels, only when both cells are empty — never
    // overwrite an office-owned header.
    const headers = await sheetsApi(
      token,
      `${config.spreadsheetId}/values/${encodeURIComponent(`${title}!${statusStart}1:${statusEnd}1`)}`,
    ).catch(() => null)
    const headerRow = Array.isArray(headers?.values?.[0]) ? headers.values[0] : []
    if (!String(headerRow[0] ?? '').trim() && !String(headerRow[1] ?? '').trim()) {
      await sheetsApi(
        token,
        `${config.spreadsheetId}/values/${encodeURIComponent(`${title}!${statusStart}1:${statusEnd}1`)}`,
        {
          method: 'PUT',
          query: { valueInputOption: 'USER_ENTERED' },
          body: { values: [['PORTAL CLAIM', 'PORTAL UPDATED']] },
        },
      ).catch(() => null)
    }
    const date = (input.dateISO ?? new Date().toISOString()).slice(0, 10)
    await sheetsApi(
      token,
      `${config.spreadsheetId}/values/${encodeURIComponent(claimStatusRange(title, rowNumber, config.statusColumns))}`,
      {
        method: 'PUT',
        query: { valueInputOption: 'USER_ENTERED' },
        body: { values: [[claimStatusCell(input.status, date), date]] },
      },
    )
    return { written: true, reason: 'ok' }
  } catch {
    return { written: false, reason: 'failed' }
  }
}
