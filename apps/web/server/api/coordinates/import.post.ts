import { z } from 'zod'
import type { H3Event } from 'h3'
import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import { insideNigeria, roundedCoordinate } from '../../utils/location-coordinates'
import {
  coordinateAccess,
  coordinateCollection,
  coordinatePatchFields,
  loadMissingCoordinateItems,
  normalizeCoordinateKind,
  type CoordinateAccess,
  type CoordinateItem,
  type CoordinateKind,
} from '../../utils/portal-coordinates'
import { getPortalScope } from '../../utils/portal'
import { parseCsv } from '../../utils/prior-year-import'

const MAX_CSV_BYTES = 2 * 1024 * 1024
const MAX_IMPORT_ROWS = 500
const REQUIRED_HEADERS = ['kind', 'id', 'latitude', 'longitude'] as const
const idSchema = z.string().uuid()

interface ImportRowResult {
  row: number
  kind: string
  id: string
  status: 'updated' | 'skipped' | 'error'
  message: string
}

interface PreparedUpdate {
  resultIndex: number
  row: number
  kind: CoordinateKind
  id: string
  latitude: number
  longitude: number
}

type RowValidation =
  | { error: string }
  | { kind: CoordinateKind; id: string; latitude: number; longitude: number }

function normaliseHeaderCell(value: string): string {
  return value
    .replace(/^\ufeff/, '')
    .trim()
    .toLowerCase()
}

async function readImportCsv(event: H3Event): Promise<string> {
  const contentType = String(getHeader(event, 'content-type') ?? '')
  let csv: string
  if (contentType.includes('text/csv')) {
    csv = String((await readRawBody(event, 'utf8')) ?? '')
  } else {
    const body = await readBody(event).catch(() => null)
    csv =
      typeof body === 'string'
        ? body
        : String((body as { csv?: unknown } | null)?.csv ?? '')
  }
  if (!csv.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a CSV file with coordinates to import',
      data: { code: 'csv_required' },
    })
  }
  if (Buffer.byteLength(csv, 'utf8') > MAX_CSV_BYTES) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That CSV is larger than 2MB — split it into smaller files',
      data: { code: 'file_too_large' },
    })
  }
  return csv
}

function parseImportCsv(csv: string): {
  index: Record<string, number>
  rows: string[][]
} {
  const parsed = parseCsv(csv)
  if (parsed.rows.length > MAX_IMPORT_ROWS) {
    throw createError({
      statusCode: 400,
      statusMessage: `Import at most ${MAX_IMPORT_ROWS} rows at a time`,
      data: { code: 'too_many_rows' },
    })
  }
  const index: Record<string, number> = {}
  parsed.header.forEach((cell, position) => {
    index[normaliseHeaderCell(cell)] = position
  })
  if (!REQUIRED_HEADERS.every((name) => Number.isInteger(index[name]))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'CSV needs kind, id, latitude and longitude headers',
      data: { code: 'csv_headers_invalid' },
    })
  }
  return { index, rows: parsed.rows }
}

function validateRow(
  rawRow: string[],
  index: Record<string, number>,
  access: Record<CoordinateKind, CoordinateAccess>,
  missingById: Map<string, CoordinateItem>,
): RowValidation {
  const cell = (name: string): string => String(rawRow[index[name] ?? -1] ?? '').trim()
  const kind = normalizeCoordinateKind(cell('kind'))
  if (!kind) return { error: 'Unknown kind — use branch, bsc, school or household' }
  const idResult = idSchema.safeParse(cell('id'))
  if (!idResult.success) return { error: 'Invalid record id' }
  const id = idResult.data
  const latitude = Number(cell('latitude'))
  const longitude = Number(cell('longitude'))
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { error: 'Latitude and longitude must be numbers' }
  }
  if (!insideNigeria(latitude, longitude)) {
    return { error: 'Coordinates are outside Nigeria' }
  }
  if (!access[kind].update)
    return { error: `Your role cannot update ${kind} coordinates` }
  if (!missingById.has(`${kind}:${id}`)) {
    return { error: 'Record has coordinates already, is out of scope or was not found' }
  }
  return { kind, id, latitude, longitude }
}

function addImportError(
  results: ImportRowResult[],
  row: number,
  kind: string,
  id: string,
  message: string,
): void {
  results.push({ row, kind, id, status: 'error', message })
}

function prepareImportRows(
  rows: string[][],
  index: Record<string, number>,
  access: Record<CoordinateKind, CoordinateAccess>,
  missingById: Map<string, CoordinateItem>,
): { results: ImportRowResult[]; updates: PreparedUpdate[] } {
  const results: ImportRowResult[] = []
  const updates: PreparedUpdate[] = []
  const seen = new Set<string>()
  rows.forEach((rawRow, rowOffset) => {
    const row = rowOffset + 2
    const cell = (name: string): string => String(rawRow[index[name] ?? -1] ?? '').trim()
    const validation = validateRow(rawRow, index, access, missingById)
    if ('error' in validation) {
      addImportError(results, row, cell('kind'), cell('id'), validation.error)
      return
    }
    const key = `${validation.kind}:${validation.id}`
    if (seen.has(key)) {
      addImportError(
        results,
        row,
        validation.kind,
        validation.id,
        'Duplicate row for this record',
      )
      return
    }
    seen.add(key)
    updates.push({
      resultIndex: results.length,
      row,
      kind: validation.kind,
      id: validation.id,
      latitude: validation.latitude,
      longitude: validation.longitude,
    })
    results.push({
      row,
      kind: validation.kind,
      id: validation.id,
      status: 'skipped',
      message: 'Pending update',
    })
  })
  return { results, updates }
}

async function runPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const run = async (): Promise<void> => {
    const index = next
    next += 1
    if (index >= items.length) return
    results[index] = await worker(items[index]!)
    return run()
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run())
  await Promise.all(workers)
  return results
}

async function applyUpdate(
  event: H3Event,
  token: string,
  update: PreparedUpdate,
): Promise<ImportRowResult> {
  try {
    await directusFetch(
      event,
      `/items/${coordinateCollection(update.kind)}/${update.id}`,
      {
        method: 'PATCH',
        accessToken: token,
        body: coordinatePatchFields(
          update.kind,
          roundedCoordinate(update.latitude),
          roundedCoordinate(update.longitude),
        ),
      },
    )
    return {
      row: update.row,
      kind: update.kind,
      id: update.id,
      status: 'updated',
      message: 'Coordinates saved',
    }
  } catch {
    return {
      row: update.row,
      kind: update.kind,
      id: update.id,
      status: 'error',
      message: 'Could not save coordinates',
    }
  }
}

/** POST /api/coordinates/import — bulk-fill missing coordinates from the CSV export. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const access = coordinateAccess(scope)
  if (!Object.values(access).some((entry) => entry.update)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot update coordinates',
      data: { code: 'coordinate_update_forbidden' },
    })
  }
  const csv = await readImportCsv(event)
  const { index, rows } = parseImportCsv(csv)
  const missing = await loadMissingCoordinateItems(event, scope, access)
  const missingById = new Map(missing.map((item) => [`${item.kind}:${item.id}`, item]))
  const { results, updates } = prepareImportRows(rows, index, access, missingById)
  const token = await directusAdminToken(event)
  const outcomes = await runPool(updates, 8, (update) =>
    applyUpdate(event, token, update),
  )
  outcomes.forEach((outcome, position) => {
    results[updates[position]!.resultIndex] = outcome
  })
  const updated = results.filter((result) => result.status === 'updated').length
  const errors = results.filter((result) => result.status === 'error').length
  return { data: { total_rows: results.length, updated, errors, results } }
})
