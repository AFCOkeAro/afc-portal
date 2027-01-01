import type { H3Event } from 'h3'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'
import { coordinateNumber, hasUsableCoordinates } from './location-coordinates'
import {
  branchCollectionScope,
  can,
  fullName,
  listItems,
  mergeFilters,
  scopeFilter,
  zoneScopeFilter,
  type PortalScope,
} from './portal'

export const COORDINATE_KINDS = [
  'branch',
  'bsc',
  'school',
  'household',
  'person',
] as const
export type CoordinateKind = (typeof COORDINATE_KINDS)[number]

export interface CoordinateAccess {
  read: boolean
  update: boolean
}

export interface CoordinateItem {
  kind: CoordinateKind
  id: string
  name: string
  code: string | null
  category: string | null
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  address: string
  contact_name: string | null
  phone: string | null
  email: string | null
  missing: boolean
}

interface CoordinateRow {
  id: string
  name?: string | null
  code?: string | null
  category?: string | null
  address?: string | null
  address_1?: string | null
  location?: string | null
  city?: string | null
  state?: string | null
  branch?: string | null
  parent_branch?: string | null
  zone?: string | null
  status?: string | null
  phone?: string | null
  email?: string | null
  contact_name?: string | null
  contact_phone?: string | null
  geo_lat?: unknown
  geo_lng?: unknown
  latitude?: unknown
  longitude?: unknown
  address_latitude?: unknown
  address_longitude?: unknown
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  address_city?: string | null
  address_state?: string | null
}

interface LookupMaps {
  branchNames: Map<string, string>
  zoneNames: Map<string, string>
}

const KIND_COLLECTIONS = {
  branch: 'branches',
  bsc: 'bible_study_centres',
  school: 'outreach_locations',
  household: 'households',
  person: 'people',
} as const

const KIND_LABELS: Record<CoordinateKind, string> = {
  branch: 'Church',
  bsc: 'Bible Study Centre',
  school: 'School / outreach',
  household: 'Household',
  person: 'Person',
}

export function coordinateKindLabel(kind: CoordinateKind): string {
  return KIND_LABELS[kind]
}

export function normalizeCoordinateKind(raw: unknown): CoordinateKind | null {
  const value = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  if (value === 'branch' || value === 'church' || value === 'branches') return 'branch'
  if (
    value === 'bsc' ||
    value === 'bible_study_centre' ||
    value === 'bible_study_center' ||
    value === 'bible_study_centres'
  ) {
    return 'bsc'
  }
  if (
    value === 'school' ||
    value === 'schools' ||
    value === 'outreach' ||
    value === 'outreach_location' ||
    value === 'outreach_school'
  ) {
    return 'school'
  }
  if (value === 'household' || value === 'households') return 'household'
  if (value === 'person' || value === 'people') return 'person'
  return null
}

export function coordinateAccess(
  scope: PortalScope,
): Record<CoordinateKind, CoordinateAccess> {
  return {
    branch: {
      read: can(scope, 'branches', 'read'),
      update: can(scope, 'branches', 'update'),
    },
    bsc: {
      read: can(scope, 'bible_study_centres', 'read'),
      update: can(scope, 'bible_study_centres', 'update'),
    },
    school: {
      read: can(scope, 'outreach_locations', 'read'),
      update: can(scope, 'outreach_locations', 'update'),
    },
    household: {
      read: can(scope, 'households', 'read'),
      update: can(scope, 'households', 'update'),
    },
    person: {
      read: can(scope, 'people', 'read'),
      update: can(scope, 'people', 'update'),
    },
  }
}

export function coordinateCollection(kind: CoordinateKind): string {
  return KIND_COLLECTIONS[kind]
}

export function coordinateLatLngFields(kind: CoordinateKind): readonly [string, string] {
  if (kind === 'household') return ['latitude', 'longitude'] as const
  if (kind === 'person') {
    return ['address_latitude', 'address_longitude'] as const
  }
  return ['geo_lat', 'geo_lng'] as const
}

export function coordinatePatchFields(
  kind: CoordinateKind,
  latitude: number,
  longitude: number,
): Record<string, number> {
  const [latField, lngField] = coordinateLatLngFields(kind)
  return { [latField]: latitude, [lngField]: longitude }
}

async function loadLookupMaps(event: H3Event): Promise<LookupMaps> {
  const token = await directusAdminToken(event).catch(() => '')
  if (!token) {
    return { branchNames: new Map(), zoneNames: new Map() }
  }
  const [branchRes, zoneRes] = await Promise.all([
    directusFetch<{ data: Array<{ id: string; name?: string | null }> }>(
      event,
      '/items/branches',
      { accessToken: token, query: { fields: 'id,name', limit: -1 } },
    ).catch(() => ({ data: [] as Array<{ id: string; name?: string | null }> })),
    directusFetch<{ data: Array<{ id: string; name?: string | null }> }>(
      event,
      '/items/zones',
      {
        accessToken: token,
        query: { fields: 'id,name', limit: -1 },
      },
    ).catch(() => ({ data: [] as Array<{ id: string; name?: string | null }> })),
  ])
  return {
    branchNames: new Map(
      branchRes.data.map((row) => [String(row.id), String(row.name ?? '')]),
    ),
    zoneNames: new Map(
      zoneRes.data.map((row) => [String(row.id), String(row.name ?? '')]),
    ),
  }
}

async function safeRows(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  filter: Record<string, unknown> | undefined,
  fields: string[],
): Promise<CoordinateRow[]> {
  const result = await listItems<CoordinateRow>(event, scope, collection, {
    filter,
    fields,
    sort: 'name',
    limit: -1,
  }).catch(() => ({ data: [] as CoordinateRow[] }))
  return result.data
}

function joinedAddress(parts: Array<unknown>): string {
  return parts
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(', ')
}

function rowAddress(kind: CoordinateKind, row: CoordinateRow): string {
  if (kind === 'branch') return joinedAddress([row.address, row.city, row.state])
  if (kind === 'bsc') return joinedAddress([row.address, row.location])
  if (kind === 'school') return joinedAddress([row.address])
  if (kind === 'person') {
    return joinedAddress([row.address, row.address_city, row.address_state])
  }
  return joinedAddress([row.address, row.address_1, row.city, row.state])
}

function rowName(kind: CoordinateKind, row: CoordinateRow): string {
  if (kind === 'person') {
    return fullName(row.first_name, row.last_name, row.preferred_name)
  }
  if (row.name) return String(row.name)
  return kind === 'household' ? 'Unnamed household' : KIND_LABELS[kind]
}

function optionalText(value: unknown): string | null {
  return value ? String(value) : null
}

function lookupName(map: Map<string, string>, id: string | null): string | null {
  if (!id) return null
  return map.get(id) ?? null
}

function itemFromRow(
  kind: CoordinateKind,
  row: CoordinateRow,
  lookups: LookupMaps,
): CoordinateItem {
  const branchId = optionalText(row.branch) ?? optionalText(row.parent_branch)
  const zoneId = optionalText(row.zone)
  return {
    kind,
    id: String(row.id),
    name: rowName(kind, row),
    code: optionalText(row.code),
    category: optionalText(row.category),
    branch: branchId,
    branch_name: lookupName(lookups.branchNames, branchId),
    zone: zoneId,
    zone_name: lookupName(lookups.zoneNames, zoneId),
    address: rowAddress(kind, row),
    contact_name: optionalText(row.contact_name),
    phone: optionalText(row.phone) ?? optionalText(row.contact_phone),
    email: optionalText(row.email),
    missing: true,
  }
}

function missingItemsFromRows(
  kind: CoordinateKind,
  rows: CoordinateRow[],
  lookups: LookupMaps,
): CoordinateItem[] {
  const [latField, lngField] = coordinateLatLngFields(kind)
  const items: CoordinateItem[] = []
  for (const row of rows) {
    const lat = row[latField as keyof CoordinateRow]
    const lng = row[lngField as keyof CoordinateRow]
    if (hasUsableCoordinates(lat, lng)) continue
    const item = itemFromRow(kind, row, lookups)
    items.push({ ...item, missing: true })
  }
  return items
}

async function loadBranchItems(
  event: H3Event,
  scope: PortalScope,
  lookups: LookupMaps,
): Promise<CoordinateItem[]> {
  const rows = await safeRows(
    event,
    scope,
    'branches',
    mergeFilters({ status: { _eq: 'active' } }, branchCollectionScope(scope)),
    [
      'id',
      'name',
      'code',
      'address',
      'city',
      'state',
      'zone',
      'phone',
      'email',
      'geo_lat',
      'geo_lng',
    ],
  )
  return missingItemsFromRows('branch', rows, lookups)
}

async function loadBscItems(
  event: H3Event,
  scope: PortalScope,
  lookups: LookupMaps,
): Promise<CoordinateItem[]> {
  const scopePredicate = scope.isArea
    ? undefined
    : scope.zoneIds.length > 0
      ? zoneScopeFilter(scope)
      : { parent_branch: { _in: scope.branchIds } }
  const rows = await safeRows(
    event,
    scope,
    'bible_study_centres',
    mergeFilters({ status: { _eq: 'active' } }, scopePredicate),
    [
      'id',
      'name',
      'code',
      'address',
      'location',
      'parent_branch',
      'zone',
      'geo_lat',
      'geo_lng',
    ],
  )
  return missingItemsFromRows('bsc', rows, lookups)
}

async function loadSchoolItems(
  event: H3Event,
  scope: PortalScope,
  lookups: LookupMaps,
): Promise<CoordinateItem[]> {
  const rows = await safeRows(
    event,
    scope,
    'outreach_locations',
    mergeFilters({ status: { _eq: 'active' } }, scopeFilter(scope)),
    [
      'id',
      'name',
      'category',
      'address',
      'branch',
      'zone',
      'contact_name',
      'contact_phone',
      'geo_lat',
      'geo_lng',
    ],
  )
  return missingItemsFromRows('school', rows, lookups)
}

async function loadHouseholdItems(
  event: H3Event,
  scope: PortalScope,
  lookups: LookupMaps,
): Promise<CoordinateItem[]> {
  const rows = await safeRows(event, scope, 'households', scopeFilter(scope), [
    'id',
    'name',
    'branch',
    'address',
    'address_1',
    'city',
    'state',
    'phone',
    'latitude',
    'longitude',
  ])
  return missingItemsFromRows('household', rows, lookups)
}

async function loadPersonItems(
  event: H3Event,
  scope: PortalScope,
  lookups: LookupMaps,
): Promise<CoordinateItem[]> {
  const result = await listItems<CoordinateRow>(event, scope, 'people', {
    filter: mergeFilters({ status: { _eq: 'active' } }, scopeFilter(scope)),
    fields: [
      'id',
      'first_name',
      'last_name',
      'preferred_name',
      'address',
      'address_city',
      'address_state',
      'branch',
      'phone',
      'email',
      'address_latitude',
      'address_longitude',
    ],
    sort: 'last_name,first_name',
    limit: -1,
  }).catch(() => ({ data: [] as CoordinateRow[] }))
  return missingItemsFromRows('person', result.data, lookups)
}

export async function loadMissingCoordinateItems(
  event: H3Event,
  scope: PortalScope,
  access = coordinateAccess(scope),
): Promise<CoordinateItem[]> {
  const lookups = await loadLookupMaps(event)
  const [branches, bscs, schools, households, people] = await Promise.all([
    access.branch.read
      ? loadBranchItems(event, scope, lookups)
      : Promise.resolve([] as CoordinateItem[]),
    access.bsc.read
      ? loadBscItems(event, scope, lookups)
      : Promise.resolve([] as CoordinateItem[]),
    access.school.read
      ? loadSchoolItems(event, scope, lookups)
      : Promise.resolve([] as CoordinateItem[]),
    access.household.read
      ? loadHouseholdItems(event, scope, lookups)
      : Promise.resolve([] as CoordinateItem[]),
    access.person.read
      ? loadPersonItems(event, scope, lookups)
      : Promise.resolve([] as CoordinateItem[]),
  ])
  return [...branches, ...bscs, ...schools, ...households, ...people]
}

export function coordinateItemFromInput(
  kind: CoordinateKind,
  row: CoordinateRow,
  lookups?: LookupMaps,
): CoordinateItem {
  return itemFromRow(
    kind,
    row,
    lookups ?? { branchNames: new Map(), zoneNames: new Map() },
  )
}

export function coordinateNumberOrNull(value: unknown): number | null {
  return coordinateNumber(value)
}
