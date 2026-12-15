import {
  branchNames,
  eventScopeFilter,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwValidation,
  visibleFields,
  type PortalScope,
} from './portal'
import { directusFetch } from './directus'
import type { H3Event } from 'h3'
import { z } from 'zod'

/**
 * Query builder execution (Dec 2026): a Metabase-style saved question is a
 * validated spec over whitelisted registers — source, filters, one
 * group-by dimension, one measure (count/sum/avg), chart type. The spec
 * can never name a collection, field or predicate outside the whitelist
 * below, and every source read carries the caller's scope predicate, so a
 * saved query run by a branch user can only ever aggregate their rows.
 */

export type ChartKind = 'scorecard' | 'bar' | 'donut' | 'table' | 'trend'

export interface QueryFilter {
  field: string
  op: 'eq' | 'neq' | 'contains' | 'gte' | 'lte' | 'in'
  value: string
}

export interface QuerySpec {
  source: string
  eventId?: string
  groupBy: string | null
  measure: { kind: 'count' } | { kind: 'sum' | 'avg'; field: string }
  filters: QueryFilter[]
}

export const querySpecSchema = z.object({
  source: z.string().min(1).max(40),
  eventId: z.string().max(80).optional(),
  groupBy: z.string().max(80).nullable(),
  measure: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('count') }),
    z.object({
      kind: z.enum(['sum', 'avg']),
      field: z.string().min(1).max(60),
    }),
  ]),
  filters: z
    .array(
      z.object({
        field: z.string().min(1).max(80),
        op: z.enum(['eq', 'neq', 'contains', 'gte', 'lte', 'in']),
        value: z.string().max(200),
      }),
    )
    .max(6),
})

interface SourceDef {
  id: string
  label: string
  collection: string
  /** Capability collection for requireCan (same as collection except registrations). */
  capability: string
  fields: string[]
  dimensions: Array<{ key: string; label: string }>
  measures: string[]
  /** Registrations need a visible event first (event-scoped precedent). */
  requiresEvent?: boolean
}

const dateDims = (field: string, label: string) => [
  { key: `month:${field}`, label: `${label} (month)` },
  { key: `year:${field}`, label: `${label} (year)` },
]

export const QUERY_SOURCES: SourceDef[] = [
  {
    id: 'people',
    label: 'People',
    collection: 'people',
    capability: 'people',
    fields: [
      'id',
      'branch',
      'gender',
      'status',
      'membership_status',
      'marital_status',
      'sunday_school_class',
      'date_of_birth',
      'created_at',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch' },
      { key: 'gender', label: 'Gender' },
      { key: 'status', label: 'Status' },
      { key: 'membership_status', label: 'Membership status' },
      { key: 'marital_status', label: 'Marital status' },
      { key: 'sunday_school_class', label: 'Sunday School level' },
      ...dateDims('created_at', 'Record created'),
    ],
    measures: [],
  },
  {
    id: 'attendance',
    label: 'Attendance sessions',
    collection: 'attendance_sessions',
    capability: 'attendance_sessions',
    fields: [
      'id',
      'branch',
      'zone',
      'session_type',
      'session_date',
      'headcount_total',
      'headcount_men',
      'headcount_women',
      'headcount_children',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch' },
      { key: 'zone', label: 'Zone' },
      { key: 'session_type', label: 'Service type' },
      ...dateDims('session_date', 'Session date'),
    ],
    measures: [
      'headcount_total',
      'headcount_men',
      'headcount_women',
      'headcount_children',
    ],
  },
  {
    id: 'blessings',
    label: 'Blessings',
    collection: 'blessings',
    capability: 'blessings',
    fields: [
      'id',
      'branch',
      'zone',
      'blessing_type',
      'count',
      'total_count',
      'male_count',
      'female_count',
      'service_date',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch' },
      { key: 'zone', label: 'Zone' },
      { key: 'blessing_type', label: 'Blessing type' },
      ...dateDims('service_date', 'Service date'),
    ],
    measures: ['count', 'total_count', 'male_count', 'female_count'],
  },
  {
    id: 'finance',
    label: 'Finance records (monthly returns)',
    collection: 'branch_financial_records',
    capability: 'branch_financial_records',
    fields: [
      'id',
      'branch',
      'month',
      'status',
      'currency',
      'income',
      'intervention',
      'faith_city',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch' },
      { key: 'status', label: 'Status' },
      { key: 'currency', label: 'Currency' },
      { key: 'month', label: 'Month' },
    ],
    measures: ['income', 'intervention', 'faith_city'],
  },
  {
    id: 'events',
    label: 'Programmes (events)',
    collection: 'events',
    capability: 'events',
    fields: ['id', 'branch', 'status', 'event_type', 'event_mode', 'start_at'],
    dimensions: [
      { key: 'branch', label: 'Branch' },
      { key: 'status', label: 'Status' },
      { key: 'event_type', label: 'Series' },
      { key: 'event_mode', label: 'Mode' },
      ...dateDims('start_at', 'Start date'),
    ],
    measures: [],
  },
  {
    id: 'registrations',
    label: 'Registrations (one programme)',
    collection: 'event_registrations',
    capability: 'event_registrations',
    fields: ['id', 'registration_status', 'age_group', 'branch', 'team'],
    dimensions: [
      { key: 'registration_status', label: 'Registration status' },
      { key: 'age_group', label: 'Age group' },
      { key: 'branch', label: 'Branch' },
      { key: 'team', label: 'Team' },
    ],
    measures: [],
    requiresEvent: true,
  },
]

export function sourceById(id: string): SourceDef | undefined {
  return QUERY_SOURCES.find((s) => s.id === id)
}

/** Client-safe metadata (labels only — no collection internals). */
export function querySourceMetadata() {
  return QUERY_SOURCES.map((s) => ({
    id: s.id,
    label: s.label,
    dimensions: s.dimensions,
    measures: s.measures,
    requiresEvent: Boolean(s.requiresEvent),
  }))
}

const MAX_ROWS = 20_000
const MAX_BUCKETS = 100

function baseField(dimKey: string): string {
  return dimKey.includes(':') ? dimKey.slice(dimKey.indexOf(':') + 1) : dimKey
}

function dimValue(row: Record<string, unknown>, dimKey: string): string {
  const raw = row[baseField(dimKey)]
  if (dimKey.startsWith('month:'))
    return raw == null || raw === '' ? '(none)' : String(raw).slice(0, 7)
  if (dimKey.startsWith('year:'))
    return raw == null || raw === '' ? '(none)' : String(raw).slice(0, 4)
  if (raw == null || raw === '') return '(none)'
  return String(raw)
}

function matches(row: Record<string, unknown>, filter: QueryFilter): boolean {
  const value = dimValue(row, filter.field)
  const wanted = filter.value
  switch (filter.op) {
    case 'eq':
      return value === wanted
    case 'neq':
      return value !== wanted
    case 'contains':
      return value.toLowerCase().includes(wanted.toLowerCase())
    case 'in':
      return wanted
        .split(',')
        .map((v) => v.trim())
        .includes(value)
    case 'gte':
    case 'lte': {
      const a = Number(value)
      const b = Number(wanted)
      if (Number.isFinite(a) && Number.isFinite(b)) {
        return filter.op === 'gte' ? a >= b : a <= b
      }
      return filter.op === 'gte' ? value >= wanted : value <= wanted
    }
  }
}

function scopePredicate(
  event: H3Event,
  scope: PortalScope,
  source: SourceDef,
  spec: QuerySpec,
): { filter?: Record<string, unknown>; serverToken?: boolean } {
  switch (source.id) {
    case 'people':
    case 'finance':
      return { filter: scopeFilter(scope, 'branch') }
    case 'attendance':
      // Church attendance excludes event sessions (standing rule).
      return {
        filter: mergeFilters(scopeFilter(scope, 'branch'), {
          event: { _null: true },
        }),
      }
    case 'blessings':
      return {
        filter: mergeFilters(scopeFilter(scope, 'branch'), {
          event: { _null: true },
        }),
      }
    case 'events':
      return { filter: eventScopeFilter(scope) }
    case 'registrations':
      if (!spec.eventId) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Choose a programme for the registrations source',
          data: { code: 'event_required' },
        })
      }
      return { filter: { event: { _eq: spec.eventId } }, serverToken: true }
    default:
      return {}
  }
}

async function fetchAllRows(
  event: H3Event,
  scope: PortalScope,
  source: SourceDef,
  filter?: Record<string, unknown>,
  serverToken = false,
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  let page = 1
  // Server-token reads (registrations of a visible event) go direct;
  // everything else keeps the caller's token + scope predicate.
  for (;;) {
    let batch: Array<Record<string, unknown>>
    let total: number
    if (serverToken) {
      const config = useRuntimeConfig(event)
      const token = String(config.directusServerToken ?? '') || scope.token
      const res = await directusFetch<{
        data: Array<Record<string, unknown>>
        meta?: { filter_count?: number }
      }>(event, `/items/${source.collection}`, {
        accessToken: token,
        query: {
          filter,
          fields: source.fields.join(','),
          page,
          limit: 500,
          meta: 'filter_count',
        },
      })
      batch = res.data ?? []
      total = res.meta?.filter_count ?? batch.length
    } else {
      const res = await listItems<Record<string, unknown>>(
        event,
        scope,
        source.collection,
        {
          filter,
          fields: source.fields,
          page,
          limit: 500,
        },
      )
      batch = res.data
      total = res.meta.total
    }
    rows.push(...batch)
    if (rows.length > MAX_ROWS) {
      throw createError({
        statusCode: 413,
        statusMessage:
          'This query matches too many rows to aggregate safely — add a filter (for example a branch or a date range) and run it again.',
        data: { code: 'query_too_large' },
      })
    }
    if (rows.length >= total || batch.length === 0) return rows
    page += 1
  }
}

export interface QueryRunResult {
  rows: Array<{ label: string; value: number }>
  total: number
  rowCount: number
  truncated: boolean
  sourceLabel: string
}

export async function runQuerySpec(
  event: H3Event,
  scope: PortalScope,
  spec: QuerySpec,
): Promise<QueryRunResult> {
  const source = sourceById(spec.source)
  if (!source) {
    throw createError({
      statusCode: 400,
      statusMessage: `Unknown source: ${spec.source}`,
      data: { code: 'unknown_query_source' },
    })
  }
  requireCan(scope, source.capability, 'read')

  const visible = new Set(visibleFields(scope, source.collection, source.fields))
  const allowedDims = new Set(source.dimensions.map((d) => d.key))
  if (spec.groupBy && !allowedDims.has(spec.groupBy)) {
    throw createError({
      statusCode: 400,
      statusMessage: `Cannot group by ${spec.groupBy} on ${source.label}`,
      data: { code: 'invalid_group_by' },
    })
  }
  for (const filter of spec.filters) {
    if (!allowedDims.has(filter.field)) {
      throw createError({
        statusCode: 400,
        statusMessage: `Cannot filter by ${filter.field} on ${source.label}`,
        data: { code: 'invalid_filter_field' },
      })
    }
  }
  if (
    spec.measure.kind !== 'count' &&
    (!source.measures.includes(spec.measure.field) || !visible.has(spec.measure.field))
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: `Cannot measure ${spec.measure.field} on ${source.label}`,
      data: { code: 'invalid_measure' },
    })
  }

  if (source.requiresEvent) {
    const visibleEvent = await listItems(event, scope, 'events', {
      filter: mergeFilters(eventScopeFilter(scope), {
        id: { _eq: spec.eventId },
      }),
      fields: ['id'],
      limit: 1,
    })
    if (!visibleEvent.data[0]) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That programme is outside your scope',
        data: { code: 'event_out_of_scope' },
      })
    }
  }

  const { filter, serverToken } = scopePredicate(event, scope, source, spec)
  let all = await fetchAllRows(event, scope, source, filter, serverToken)
  if (spec.filters.length > 0) {
    all = all.filter((row) => spec.filters.every((f) => matches(row, f)))
  }

  const labelFor = async (dimKey: string | null, raw: string): Promise<string> => {
    if (!dimKey || raw === '(none)') return raw === '(none)' ? 'Not recorded' : raw
    const field = baseField(dimKey)
    if (field === 'branch') {
      try {
        const names = await branchNames(event, scope)
        return names.get(raw) ?? raw
      } catch {
        return raw
      }
    }
    if (field === 'zone') {
      try {
        const zones = await listItems<{ id: string; name: string }>(
          event,
          scope,
          'zones',
          {
            fields: ['id', 'name'],
            limit: -1,
          },
        )
        const name = zones.data.find((z) => String(z.id) === raw)?.name
        return name ?? raw
      } catch {
        return raw
      }
    }
    return raw
  }

  const buckets = new Map<string, { sum: number; n: number }>()
  for (const row of all) {
    const key = spec.groupBy ? dimValue(row, spec.groupBy) : 'All'
    const bucket = buckets.get(key) ?? { sum: 0, n: 0 }
    bucket.n += 1
    if (spec.measure.kind !== 'count') {
      const v = Number(row[spec.measure.field])
      if (Number.isFinite(v)) bucket.sum += v
    }
    buckets.set(key, bucket)
  }

  const valueOf = (b: { sum: number; n: number }): number => {
    if (spec.measure.kind === 'count') return b.n
    if (spec.measure.kind === 'avg')
      return b.n > 0 ? Math.round((b.sum / b.n) * 100) / 100 : 0
    return b.sum
  }

  let entries = [...buckets.entries()].map(([label, b]) => ({ label, value: valueOf(b) }))
  const isDateDim =
    spec.groupBy?.startsWith('month:') || spec.groupBy?.startsWith('year:')
  entries.sort((a, b) =>
    isDateDim
      ? a.label.localeCompare(b.label)
      : b.value - a.value || a.label.localeCompare(b.label),
  )

  let truncated = false
  if (entries.length > MAX_BUCKETS) {
    truncated = true
    const kept = entries.slice(0, MAX_BUCKETS - 1)
    const rest = entries.slice(MAX_BUCKETS - 1)
    kept.push({
      label: 'Other',
      value: rest.reduce((acc, e) => acc + e.value, 0),
    })
    entries = kept
  }

  const labels = await Promise.all(entries.map((e) => labelFor(spec.groupBy, e.label)))
  const rows = entries.map((e, i) => ({ label: labels[i] ?? e.label, value: e.value }))
  return {
    rows,
    total: rows.reduce((acc, r) => acc + r.value, 0),
    rowCount: all.length,
    truncated,
    sourceLabel: source.label,
  }
}

export function parseQuerySpec(body: unknown): QuerySpec {
  const parsed = querySpecSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  return parsed.data as QuerySpec
}

export async function requirePortalScope(event: H3Event): Promise<PortalScope> {
  return getPortalScope(event)
}
