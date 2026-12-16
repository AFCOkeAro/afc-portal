import type { H3Event } from 'h3'
import { z } from 'zod'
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

/**
 * Query builder execution (Dec 2026): a Metabase-style saved question is a
 * validated spec over whitelisted registers — source, filters, one
 * group-by dimension, one measure (count/sum/avg), optional goal. The spec
 * can never name a collection, field or predicate outside the whitelist
 * below, and every source read carries the caller's scope predicate, so a
 * saved query run by a branch user can only ever aggregate their rows.
 *
 * Dashboard-level filters (Dec 2026, v2): a custom dashboard can apply a
 * date range and universal dimension filters (branch/zone/gender/age
 * group) to its widgets at run time through `overrides` — applied only to
 * sources that actually carry that dimension/date field.
 */

export type ChartKind = 'scorecard' | 'bar' | 'donut' | 'table' | 'trend' | 'progress'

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
  /** Optional target for the progress chart (value runs towards goal). */
  goal?: number
}

const queryFilterSchema = z.object({
  field: z.string().min(1).max(80),
  op: z.enum(['eq', 'neq', 'contains', 'gte', 'lte', 'in']),
  value: z.string().max(200),
})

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
  filters: z.array(queryFilterSchema).max(6),
  goal: z.number().positive().max(1e12).optional(),
})

export const runOverridesSchema = z.object({
  date_from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  date_to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  filters: z
    .array(
      z.object({
        field: z.string().min(1).max(80),
        values: z.array(z.string().min(1).max(160)).min(1).max(200),
      }),
    )
    .max(10)
    .optional(),
})

export type QueryOverrides = z.infer<typeof runOverridesSchema>

export interface QueryOption {
  label: string
  value: string
}

export type OptionSource = 'branches' | 'zones' | QueryOption[]

export interface QueryDimension {
  key: string
  label: string
  options?: OptionSource
}

interface SourceDef {
  id: string
  label: string
  collection: string
  /** Capability collection for requireCan (same as collection except registrations). */
  capability: string
  fields: string[]
  dimensions: QueryDimension[]
  measures: string[]
  /** Registrations need a visible event first (event-scoped precedent). */
  requiresEvent?: boolean
  /** Church-wide attendance/blessings/visitors exclude event-linked rows. */
  churchOnly?: boolean
  /** Date column used by dashboard date-range overrides. */
  dateField?: string
  dateKind?: 'date' | 'timestamp' | 'month'
}

function opt(pairs: Array<[string, string]>): QueryOption[] {
  return pairs.map(([value, label]) => ({ label, value }))
}

const GENDER_OPTIONS = opt([
  ['male', 'Male'],
  ['female', 'Female'],
  ['unspecified', 'Unspecified'],
])
const AGE_GROUP_OPTIONS = opt([
  ['adult', 'Adult'],
  ['youth', 'Youth'],
  ['teen', 'Teen'],
  ['child', 'Child'],
  ['unknown', 'Unknown'],
])

const dateDims = (field: string, label: string): QueryDimension[] => [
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
      'created_at',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch', options: 'branches' },
      { key: 'gender', label: 'Gender', options: GENDER_OPTIONS },
      {
        key: 'status',
        label: 'Status',
        options: opt([
          ['active', 'Active'],
          ['archived', 'Archived'],
        ]),
      },
      {
        key: 'membership_status',
        label: 'Membership status',
        options: opt([
          ['member', 'Member'],
          ['child', 'Child'],
          ['visitor', 'Visitor'],
        ]),
      },
      {
        key: 'marital_status',
        label: 'Marital status',
        options: opt([
          ['married', 'Married'],
          ['single', 'Single'],
        ]),
      },
      ...dateDims('created_at', 'Added'),
    ],
    measures: [],
    dateField: 'created_at',
    dateKind: 'timestamp',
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
      'event',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch', options: 'branches' },
      { key: 'zone', label: 'Zone', options: 'zones' },
      {
        key: 'session_type',
        label: 'Service type',
        options: opt([
          ['devotional', 'Devotional'],
          ['sunday_service', 'Sunday service'],
          ['sunday_school', 'Sunday school'],
          ['bible_study', 'Bible study'],
          ['prayer_room', 'Prayer room'],
          ['revival_service', 'Revival service'],
          ['youth_service', 'Youth service'],
          ['elementary', 'Elementary'],
        ]),
      },
      ...dateDims('session_date', 'Session date'),
    ],
    measures: [
      'headcount_total',
      'headcount_men',
      'headcount_women',
      'headcount_children',
    ],
    churchOnly: true,
    dateField: 'session_date',
    dateKind: 'date',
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
      'event',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch', options: 'branches' },
      { key: 'zone', label: 'Zone', options: 'zones' },
      {
        key: 'blessing_type',
        label: 'Blessing type',
        options: opt([
          ['salvation', 'Salvation'],
          ['sanctification', 'Sanctification'],
          ['baptism_holy_ghost', 'Baptism of the Holy Ghost'],
          ['healing', 'Healing'],
          ['reanointing', 'Reanointing'],
          ['other', 'Other'],
        ]),
      },
      ...dateDims('service_date', 'Service date'),
    ],
    measures: ['count', 'total_count', 'male_count', 'female_count'],
    churchOnly: true,
    dateField: 'service_date',
    dateKind: 'date',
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
      { key: 'branch', label: 'Branch', options: 'branches' },
      {
        key: 'status',
        label: 'Status',
        options: opt([
          ['submitted', 'Submitted'],
          ['confirmed', 'Confirmed'],
        ]),
      },
      { key: 'currency', label: 'Currency', options: opt([['NGN', 'NGN']]) },
      { key: 'month', label: 'Month' },
    ],
    measures: ['income', 'intervention', 'faith_city'],
    dateField: 'month',
    dateKind: 'month',
  },
  {
    id: 'events',
    label: 'Programmes (events)',
    collection: 'events',
    capability: 'events',
    fields: ['id', 'branch', 'status', 'event_type', 'event_mode', 'start_at'],
    dimensions: [
      { key: 'branch', label: 'Branch', options: 'branches' },
      {
        key: 'status',
        label: 'Status',
        options: opt([
          ['draft', 'Draft'],
          ['published', 'Published'],
          ['closed', 'Closed'],
          ['cancelled', 'Cancelled'],
        ]),
      },
      {
        key: 'event_type',
        label: 'Series',
        options: opt([
          ['service', 'Service'],
          ['summit', 'Summit'],
          ['camp', 'Camp'],
          ['training', 'Training'],
          ['outreach', 'Outreach'],
          ['social', 'Social'],
          ['other', 'Other'],
        ]),
      },
      ...dateDims('start_at', 'Start'),
    ],
    measures: [],
    dateField: 'start_at',
    dateKind: 'timestamp',
  },
  {
    id: 'registrations',
    label: 'Registrations (one programme)',
    collection: 'event_registrations',
    capability: 'event_registrations',
    fields: [
      'id',
      'registration_status',
      'age_group',
      'branch',
      'team',
      'source',
      'payment_status',
      'participant_category',
      'amount_expected',
      'amount_paid',
      'created_at',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch', options: 'branches' },
      {
        key: 'registration_status',
        label: 'Registration status',
        options: opt([
          ['pending', 'Pending'],
          ['confirmed', 'Confirmed'],
          ['attended', 'Attended'],
          ['waitlisted', 'Waitlisted'],
          ['cancelled', 'Cancelled'],
        ]),
      },
      { key: 'age_group', label: 'Age group', options: AGE_GROUP_OPTIONS },
      {
        key: 'source',
        label: 'Source',
        options: opt([
          ['public_form', 'Public form'],
          ['staff', 'Staff'],
          ['speaker', 'Speaker'],
        ]),
      },
      ...dateDims('created_at', 'Registered'),
    ],
    measures: ['amount_expected', 'amount_paid'],
    requiresEvent: true,
    dateField: 'created_at',
    dateKind: 'timestamp',
  },
  {
    id: 'households',
    label: 'Households',
    collection: 'households',
    capability: 'households',
    fields: ['id', 'branch', 'zone', 'status', 'created_at'],
    dimensions: [
      { key: 'branch', label: 'Branch', options: 'branches' },
      { key: 'zone', label: 'Zone', options: 'zones' },
      {
        key: 'status',
        label: 'Status',
        options: opt([
          ['active', 'Active'],
          ['inactive', 'Inactive'],
        ]),
      },
      ...dateDims('created_at', 'Created'),
    ],
    measures: [],
    dateField: 'created_at',
    dateKind: 'timestamp',
  },
  {
    id: 'visitors',
    label: 'Visitors',
    collection: 'visitors',
    capability: 'visitors',
    fields: ['id', 'branch', 'status', 'age_group', 'visit_date', 'created_at', 'event'],
    dimensions: [
      { key: 'branch', label: 'Branch', options: 'branches' },
      {
        key: 'status',
        label: 'Status',
        options: opt([
          ['new', 'New'],
          ['follow_up', 'Follow-up'],
          ['converted', 'Converted'],
        ]),
      },
      { key: 'age_group', label: 'Age group', options: AGE_GROUP_OPTIONS },
      ...dateDims('visit_date', 'Visit date'),
    ],
    measures: [],
    churchOnly: true,
    dateField: 'visit_date',
    dateKind: 'date',
  },
  {
    id: 'welfare',
    label: 'Welfare cases',
    collection: 'welfare_cases',
    capability: 'welfare_cases',
    fields: [
      'id',
      'branch',
      'status',
      'category',
      'priority',
      'amount_requested',
      'amount_approved',
      'amount_assisted',
      'opened_at',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch', options: 'branches' },
      {
        key: 'status',
        label: 'Status',
        options: opt([
          ['open', 'Open'],
          ['closed', 'Closed'],
        ]),
      },
      {
        key: 'category',
        label: 'Category',
        options: opt([
          ['financial', 'Financial'],
          ['medical', 'Medical'],
          ['other', 'Other'],
        ]),
      },
      {
        key: 'priority',
        label: 'Priority',
        options: opt([
          ['high', 'High'],
          ['medium', 'Medium'],
          ['low', 'Low'],
        ]),
      },
      ...dateDims('opened_at', 'Opened'),
    ],
    measures: ['amount_requested', 'amount_approved', 'amount_assisted'],
    dateField: 'opened_at',
    dateKind: 'date',
  },
  {
    id: 'sunday_school',
    label: 'Sunday School classes',
    collection: 'sunday_school_classes',
    capability: 'sunday_school_classes',
    fields: [
      'id',
      'class_name',
      'branch',
      'zone',
      'status',
      'level',
      'gender',
      'students_count',
    ],
    dimensions: [
      { key: 'branch', label: 'Branch', options: 'branches' },
      { key: 'zone', label: 'Zone', options: 'zones' },
      {
        key: 'status',
        label: 'Status',
        options: opt([
          ['active', 'Active'],
          ['inactive', 'Inactive'],
        ]),
      },
      {
        key: 'level',
        label: 'Level',
        options: opt([
          ['elementary', 'Elementary'],
          ['junior', 'Junior'],
          ['senior', 'Senior'],
        ]),
      },
      {
        key: 'gender',
        label: 'Gender',
        options: opt([
          ['all', 'All'],
          ['male', 'Male'],
          ['female', 'Female'],
        ]),
      },
    ],
    measures: ['students_count'],
  },
]

export function sourceById(id: string): SourceDef | undefined {
  return QUERY_SOURCES.find((s) => s.id === id)
}

async function resolveOptionSource(
  event: H3Event,
  scope: PortalScope,
  source: OptionSource | undefined,
  cache: { branches?: QueryOption[]; zones?: QueryOption[] },
): Promise<QueryOption[] | null> {
  if (!source) return null
  if (Array.isArray(source)) return source
  if (source === 'branches') {
    if (!cache.branches) {
      try {
        const rows = await listItems<{ id: string; name: string }>(
          event,
          scope,
          'branches',
          { fields: ['id', 'name'], sort: 'name', limit: -1 },
        )
        cache.branches = rows.data.map((r) => ({
          label: r.name,
          value: String(r.id),
        }))
      } catch {
        cache.branches = []
      }
    }
    return cache.branches
  }
  if (!cache.zones) {
    try {
      const rows = await listItems<{ id: string; name: string }>(event, scope, 'zones', {
        fields: ['id', 'name'],
        sort: 'name',
        limit: -1,
      })
      cache.zones = rows.data.map((r) => ({
        label: r.name,
        value: String(r.id),
      }))
    } catch {
      cache.zones = []
    }
  }
  return cache.zones
}

/** Client-safe metadata (labels + option lists only — no collection internals). */
export async function querySourceMetadata(event: H3Event, scope: PortalScope) {
  const cache: { branches?: QueryOption[]; zones?: QueryOption[] } = {}
  return Promise.all(
    QUERY_SOURCES.map(async (s) => ({
      id: s.id,
      label: s.label,
      requiresEvent: Boolean(s.requiresEvent),
      dateFilterable: Boolean(s.dateField),
      dimensions: await Promise.all(
        s.dimensions.map(async (d) => ({
          key: d.key,
          label: d.label,
          options: await resolveOptionSource(event, scope, d.options, cache),
        })),
      ),
      measures: s.measures,
    })),
  )
}

/**
 * Universal dashboard filter set (Dec 2026): a dashboard filter applies to
 * every widget whose source carries that dimension (or date field); other
 * widgets ignore it, like Metabase's linked cards.
 */
const DASHBOARD_FILTER_DEFS: Array<{
  key: string
  label: string
  kind: 'date' | 'dimension'
  dimensionKey?: string
  options?: OptionSource
}> = [
  { key: 'date', label: 'Date range', kind: 'date' },
  {
    key: 'branch',
    label: 'Branch',
    kind: 'dimension',
    dimensionKey: 'branch',
    options: 'branches',
  },
  {
    key: 'zone',
    label: 'Zone',
    kind: 'dimension',
    dimensionKey: 'zone',
    options: 'zones',
  },
  {
    key: 'gender',
    label: 'Gender',
    kind: 'dimension',
    dimensionKey: 'gender',
    options: GENDER_OPTIONS,
  },
  {
    key: 'age_group',
    label: 'Age group',
    kind: 'dimension',
    dimensionKey: 'age_group',
    options: AGE_GROUP_OPTIONS,
  },
]

export const DASHBOARD_FILTER_KEYS = DASHBOARD_FILTER_DEFS.map((d) => d.key) as [
  string,
  ...string[],
]

export async function dashboardFilterMetadata(event: H3Event, scope: PortalScope) {
  const cache: { branches?: QueryOption[]; zones?: QueryOption[] } = {}
  return Promise.all(
    DASHBOARD_FILTER_DEFS.map(async (d) => ({
      key: d.key,
      label: d.label,
      kind: d.kind,
      options: await resolveOptionSource(event, scope, d.options, cache),
    })),
  )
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
      if (Number.isFinite(a) && Number.isFinite(b) && wanted !== '') {
        return filter.op === 'gte' ? a >= b : a <= b
      }
      return filter.op === 'gte' ? value >= wanted : value <= wanted
    }
  }
}

function scopePredicate(
  scope: PortalScope,
  source: SourceDef,
  spec: QuerySpec,
): { filter?: Record<string, unknown>; serverToken?: boolean } {
  if (source.id === 'events') return { filter: eventScopeFilter(scope) }
  if (source.id === 'registrations') {
    if (!spec.eventId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose a programme for the registrations source',
        data: { code: 'event_required' },
      })
    }
    return { filter: { event: { _eq: spec.eventId } }, serverToken: true }
  }
  return {
    filter: mergeFilters(
      scopeFilter(scope, 'branch'),
      source.churchOnly ? { event: { _null: true } } : undefined,
    ),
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
        { filter, fields: source.fields, page, limit: 500 },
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
  /** Dimensions from spec/overrides that apply to this source (for UI hints). */
  appliedFilters: string[]
}

export async function runQuerySpec(
  event: H3Event,
  scope: PortalScope,
  spec: QuerySpec,
  overrides?: QueryOverrides,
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

  const { filter, serverToken } = scopePredicate(scope, source, spec)
  let all = await fetchAllRows(event, scope, source, filter, serverToken)
  if (spec.filters.length > 0) {
    all = all.filter((row) => spec.filters.every((f) => matches(row, f)))
  }

  const appliedFilters: string[] = []

  // Dashboard dimension overrides: applied only where the source carries
  // the dimension; other widgets ignore the filter.
  if (overrides?.filters?.length) {
    const active = overrides.filters.filter((f) => allowedDims.has(f.field))
    if (active.length > 0) {
      for (const f of active) appliedFilters.push(f.field)
      all = all.filter((row) =>
        active.every((f) => f.values.includes(dimValue(row, f.field))),
      )
    }
  }

  // Dashboard date-range override on the source's date column.
  if ((overrides?.date_from || overrides?.date_to) && source.dateField) {
    const field = source.dateField
    const kind = source.dateKind ?? 'date'
    const normalize = (raw: unknown): string => {
      const v = String(raw ?? '').trim()
      if (!v) return ''
      return kind === 'month' ? v.slice(0, 7) : v.slice(0, 10)
    }
    const from = overrides.date_from
      ? kind === 'month'
        ? overrides.date_from.slice(0, 7)
        : overrides.date_from
      : ''
    const to = overrides.date_to
      ? kind === 'month'
        ? overrides.date_to.slice(0, 7)
        : overrides.date_to
      : ''
    all = all.filter((row) => {
      const v = normalize(row[field])
      if (!v) return false
      if (from && v < from) return false
      if (to && v > to) return false
      return true
    })
    appliedFilters.push('date')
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
          { fields: ['id', 'name'], limit: -1 },
        )
        const name = zones.data.find((z) => String(z.id) === raw)?.name
        return name ?? raw
      } catch {
        return raw
      }
    }
    // Coded dimensions render their human label ("sunday_school" ->
    // "Sunday school", "married" -> "Married"); raw values stay the filter
    // vocabulary server-side.
    const dimDef = source.dimensions.find((d) => d.key === dimKey)
    if (dimDef && Array.isArray(dimDef.options)) {
      const match = dimDef.options.find((o) => o.value === raw)
      if (match) return match.label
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
    return Math.round(b.sum * 100) / 100
  }

  let entries = [...buckets.entries()].map(([label, b]) => ({
    label,
    value: valueOf(b),
  }))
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
      value: Math.round(rest.reduce((acc, e) => acc + e.value, 0) * 100) / 100,
    })
    entries = kept
  }

  const labels = await Promise.all(entries.map((e) => labelFor(spec.groupBy, e.label)))
  const rows = entries.map((e, i) => ({ label: labels[i] ?? e.label, value: e.value }))
  return {
    rows,
    total: Math.round(rows.reduce((acc, r) => acc + r.value, 0) * 100) / 100,
    rowCount: all.length,
    truncated,
    sourceLabel: source.label,
    appliedFilters,
  }
}

export function parseQuerySpec(body: unknown): QuerySpec {
  const parsed = querySpecSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  return parsed.data as QuerySpec
}

export function parseRunOverrides(raw: unknown): QueryOverrides | undefined {
  if (raw == null) return undefined
  const parsed = runOverridesSchema.safeParse(raw)
  if (!parsed.success) throwValidation(parsed.error)
  return parsed.data
}

export async function requirePortalScope(event: H3Event): Promise<PortalScope> {
  return getPortalScope(event)
}

/* ------------------------------------------------------------------ */
/* Custom dashboard documents (0176 + 0178 config)                     */
/* ------------------------------------------------------------------ */

export const dashboardWidgetSchema = z.object({
  id: z.string().min(1).max(60),
  queryId: z.string().min(1).max(80),
  span: z.union([z.literal(1), z.literal(2)]),
  /** Section id inside config.sections; null/absent = ungrouped. */
  section: z.string().min(1).max(60).nullable().optional(),
})

export const dashboardConfigSchema = z.object({
  description: z.string().max(600).optional(),
  filters: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        key: z.enum(DASHBOARD_FILTER_KEYS),
        label: z.string().trim().min(1).max(60),
      }),
    )
    .max(6)
    .optional(),
  sections: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        title: z.string().trim().min(1).max(120),
        description: z.string().max(400).optional(),
      }),
    )
    .max(12)
    .optional(),
})

export function parseDashboardConfig(
  raw: unknown,
): z.infer<typeof dashboardConfigSchema> | undefined {
  if (raw === undefined) return undefined
  const parsed = dashboardConfigSchema.safeParse(raw ?? {})
  if (!parsed.success) throwValidation(parsed.error)
  return parsed.data
}
