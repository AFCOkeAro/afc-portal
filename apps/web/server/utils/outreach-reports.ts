import type { H3Event } from 'h3'
import { OUTREACH_LOCATION_CATEGORIES, OUTREACH_LOCATION_OWNERSHIP } from '@afc/shared'
import {
  branchNames,
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  requireZoneInScope,
  resolveZoneAreaBranchIds,
  scopeFilter,
  scopeZoneIds,
  throwStoreUnavailable,
  type PortalScope,
} from './portal'

export const OUTREACH_CATEGORY_LABELS: Record<string, string> = {
  primary_school: 'Primary school',
  secondary_school: 'Secondary school',
  prison: 'Prison',
  skills_centre: 'Skills centre',
  hospital: 'Hospital',
  other: 'Other',
}

export interface OutreachReportRow {
  id: string
  name: string
  category: string
  category_label: string
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  address: string | null
  ownership: string
  contact_name: string | null
  contact_phone: string | null
  visiting_days: string | null
  notes: string | null
  secretary_count: number
  secretary_names: string[]
  has_secretary: boolean
}

export interface OutreachReport {
  filters: {
    branch: string | null
    zone: string | null
    area: string | null
    category: string
    ownership: string
    search: string
  }
  rows: OutreachReportRow[]
  meta: {
    total: number
    totals: {
      locations: number
      secretaries: number
      assigned_locations: number
      unassigned_locations: number
    }
    by_category: Array<{ category: string; label: string; count: number }>
    by_ownership: Array<{ ownership: string; count: number }>
  }
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function validationError(field: string, message: string): never {
  throw createError({
    statusCode: 400,
    statusMessage: message,
    data: { code: 'validation_error', fields: { [field]: message } },
  })
}

/**
 * Phase 3 Outreach & AVS report: scoped mission-field register with category
 * and ownership summaries plus secretary coverage from the assignment
 * junction. Reuses the existing outreach_locations and
 * outreach_location_secretaries read grants; no new collection.
 */
export async function buildOutreachReport(
  event: H3Event,
  rawQuery: Record<string, unknown> = {},
  options: { scope?: PortalScope } = {},
): Promise<OutreachReport> {
  const scope = options.scope ?? (await getPortalScope(event))
  requireCan(scope, 'outreach_locations', 'read')

  const branch = readString(rawQuery.branch)
  const zone = readString(rawQuery.zone)
  const area = readString(rawQuery.area)
  const category = readString(rawQuery.category) ?? 'all'
  const ownership = readString(rawQuery.ownership) ?? 'all'
  const search = readString(rawQuery.search)?.slice(0, 120) ?? ''

  if (
    category !== 'all' &&
    !(OUTREACH_LOCATION_CATEGORIES as readonly string[]).includes(category)
  ) {
    validationError('category', 'Choose a known outreach category or all')
  }
  if (
    ownership !== 'all' &&
    !(OUTREACH_LOCATION_OWNERSHIP as readonly string[]).includes(ownership)
  ) {
    validationError('ownership', 'Choose private, public or all')
  }
  if (branch && !scope.isArea && !scope.branchIds.includes(branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  requireZoneInScope(scope, zone, await scopeZoneIds(event, scope))
  if (area && !scope.isArea && area !== scope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }

  let branchIds: string[] | undefined
  if (branch) branchIds = [branch]
  if (zone || area) {
    const picked =
      (await resolveZoneAreaBranchIds(
        event,
        scope,
        zone ?? undefined,
        area ?? undefined,
      )) ?? []
    branchIds = branchIds ? branchIds.filter((id) => picked.includes(id)) : picked
  }

  try {
    const [locationRows, branches, zoneRows] = await Promise.all([
      listItems<Record<string, unknown>>(event, scope, 'outreach_locations', {
        filter: mergeFilters(
          branchIds ? { branch: { _in: branchIds } } : undefined,
          category !== 'all' ? { category: { _eq: category } } : undefined,
          ownership !== 'all' ? { ownership: { _eq: ownership } } : undefined,
          scopeFilter(scope),
        ),
        fields: [
          'id',
          'branch',
          'zone',
          'name',
          'category',
          'address',
          'ownership',
          'contact_name',
          'contact_phone',
          'visiting_days',
          'notes',
          'created_at',
        ],
        sort: 'name',
        limit: -1,
        search: search || undefined,
      }),
      branchNames(event, scope).catch(() => new Map<string, string>()),
      listItems<{ id: string; name: string }>(event, scope, 'zones', {
        fields: ['id', 'name'],
        limit: -1,
      }).catch(() => ({ data: [] as Array<{ id: string; name: string }> })),
    ])
    const zoneNames = new Map(zoneRows.data.map((row) => [String(row.id), row.name]))
    const locationIds = locationRows.data.map((row) => String(row.id))
    const links =
      locationIds.length > 0 && can(scope, 'outreach_location_secretaries', 'read')
        ? await listItems<{ location?: unknown; person?: unknown }>(
            event,
            scope,
            'outreach_location_secretaries',
            {
              filter: { location: { _in: locationIds } },
              fields: ['location', 'person'],
              limit: -1,
            },
          ).catch(() => ({ data: [] as Array<{ location?: unknown; person?: unknown }> }))
        : { data: [] as Array<{ location?: unknown; person?: unknown }> }
    const personIds = [
      ...new Set(
        links.data
          .map((row) => String(row.person ?? ''))
          .filter((value) => value.length > 0),
      ),
    ]
    const people =
      personIds.length > 0 && can(scope, 'people', 'read')
        ? await listItems<Record<string, unknown>>(event, scope, 'people', {
            filter: { id: { _in: personIds } },
            fields: ['id', 'first_name', 'last_name', 'preferred_name'],
            limit: personIds.length,
          }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
        : { data: [] as Array<Record<string, unknown>> }
    const personNames = new Map(
      people.data.map((row) => {
        const full =
          `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim()
        return [
          String(row.id),
          String(row.preferred_name ?? '').trim() || full || 'Unnamed secretary',
        ]
      }),
    )
    const secretaryNames = new Map<string, Set<string>>()
    const uniqueSecretaries = new Set<string>()
    for (const row of links.data) {
      const location = String(row.location ?? '')
      const person = String(row.person ?? '')
      if (!location || !person) continue
      uniqueSecretaries.add(person)
      const set = secretaryNames.get(location) ?? new Set<string>()
      set.add(personNames.get(person) ?? 'Unnamed secretary')
      secretaryNames.set(location, set)
    }

    const rows: OutreachReportRow[] = locationRows.data.map((row) => {
      const id = String(row.id)
      const names = [...(secretaryNames.get(id) ?? new Set<string>())].sort((a, b) =>
        a.localeCompare(b),
      )
      const categoryValue = String(row.category ?? 'other')
      return {
        id,
        name: String(row.name ?? 'Unnamed location'),
        category: categoryValue,
        category_label: OUTREACH_CATEGORY_LABELS[categoryValue] ?? categoryValue,
        branch: row.branch ? String(row.branch) : null,
        branch_name: row.branch ? (branches.get(String(row.branch)) ?? null) : null,
        zone: row.zone ? String(row.zone) : null,
        zone_name: row.zone ? (zoneNames.get(String(row.zone)) ?? null) : null,
        address: row.address ? String(row.address) : null,
        ownership: String(row.ownership ?? 'private'),
        contact_name: row.contact_name ? String(row.contact_name) : null,
        contact_phone: row.contact_phone ? String(row.contact_phone) : null,
        visiting_days: row.visiting_days ? String(row.visiting_days) : null,
        notes: row.notes ? String(row.notes) : null,
        secretary_count: names.length,
        secretary_names: names,
        has_secretary: names.length > 0,
      }
    })

    const byCategory = OUTREACH_LOCATION_CATEGORIES.map((value) => ({
      category: value,
      label: OUTREACH_CATEGORY_LABELS[value] ?? value,
      count: rows.filter((row) => row.category === value).length,
    })).filter((entry) => entry.count > 0)
    const byOwnership = OUTREACH_LOCATION_OWNERSHIP.map((value) => ({
      ownership: value,
      count: rows.filter((row) => row.ownership === value).length,
    })).filter((entry) => entry.count > 0)
    const assigned = rows.filter((row) => row.has_secretary).length
    return {
      filters: { branch, zone, area, category, ownership, search },
      rows,
      meta: {
        total: rows.length,
        totals: {
          locations: rows.length,
          secretaries: uniqueSecretaries.size,
          assigned_locations: assigned,
          unassigned_locations: rows.length - assigned,
        },
        by_category: byCategory,
        by_ownership: byOwnership,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'outreach_store', '0051')
  }
}
