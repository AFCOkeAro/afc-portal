import type { H3Event } from 'h3'
import { missingProfileFields } from '@afc/shared'
import {
  loadMissingCoordinateItems,
  type CoordinateItem,
  type CoordinateKind,
} from './portal-coordinates'
import {
  branchCollectionScope,
  fullName,
  listItems,
  mergeFilters,
  scopeFilter,
  type PortalScope,
} from './portal'

export interface DataQualityContactItem {
  kind: 'person' | 'household' | 'branch'
  id: string
  name: string
  branch: string | null
  branch_name: string | null
  issue: string
  phone: string | null
  email: string | null
}

export interface DataQualityDuplicateMember {
  id: string
  name: string
  branch: string | null
  branch_name: string | null
  phone: string | null
  email: string | null
}

export interface DataQualityDuplicateGroup {
  kind: 'person' | 'household'
  reason: 'phone' | 'name_branch'
  key: string
  count: number
  members: DataQualityDuplicateMember[]
}

export interface DataQualityIncompleteItem {
  id: string
  name: string
  branch: string | null
  branch_name: string | null
  missing_fields: string[]
  missing_count: number
}

export interface DataQualityReport {
  generatedAt: string
  totals: {
    branches: number
    people: number
    households: number
  }
  coordinates: {
    total: number
    counts: Record<CoordinateKind, number>
    items: CoordinateItem[]
  }
  missingContacts: {
    total: number
    people: number
    households: number
    branches: number
    items: DataQualityContactItem[]
  }
  duplicates: {
    totalGroups: number
    personGroups: number
    householdGroups: number
    groups: DataQualityDuplicateGroup[]
  }
  incompleteProfiles: {
    total: number
    byField: Array<{ key: string; label: string; count: number }>
    items: DataQualityIncompleteItem[]
  }
}

interface PersonQualityRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  phone?: string | null
  alternate_phone?: string | null
  email?: string | null
  branch?: string | null
  address_house_number?: string | null
  address_street?: string | null
  address_lga?: string | null
  address_city?: string | null
  address_state?: string | null
  address_country?: string | null
  gender?: string | null
  date_of_birth?: string | null
  status?: string | null
}

interface HouseholdQualityRow {
  id: string
  name?: string | null
  phone?: string | null
  branch?: string | null
  address?: string | null
}

interface BranchQualityRow {
  id: string
  name?: string | null
  phone?: string | null
  email?: string | null
}

const PERSON_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'preferred_name',
  'phone',
  'alternate_phone',
  'email',
  'branch',
  'address_house_number',
  'address_street',
  'address_lga',
  'address_city',
  'address_state',
  'address_country',
  'gender',
  'date_of_birth',
  'status',
]

const HOUSEHOLD_FIELDS = ['id', 'name', 'phone', 'branch', 'address']
const BRANCH_FIELDS = ['id', 'name', 'phone', 'email']

function normalizePhone(value: unknown): string {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (digits.length < 7) return ''
  return digits.length > 10 ? digits.slice(-10) : digits
}

function normalizedName(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function personDisplayName(row: {
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
}): string {
  return (
    fullName(row.first_name, row.last_name, row.preferred_name) ||
    [row.first_name, row.last_name].filter(Boolean).join(' ').trim() ||
    'Unnamed person'
  )
}

function branchLabel(
  branchId: string | null | undefined,
  branchNames: Map<string, string>,
): string | null {
  if (!branchId) return null
  return branchNames.get(String(branchId)) ?? null
}

function groupByKeys<T>(rows: T[], keysFor: (row: T) => string[]): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const row of rows) {
    for (const key of keysFor(row)) {
      if (!key) continue
      const list = map.get(key) ?? []
      list.push(row)
      map.set(key, list)
    }
  }
  return map
}

function duplicateGroups<T extends { id: string }>(
  rows: T[],
  kind: 'person' | 'household',
  reason: 'phone' | 'name_branch',
  keyFn: (row: T) => string,
  memberFn: (row: T) => DataQualityDuplicateMember,
): DataQualityDuplicateGroup[] {
  const groups = groupByKeys(rows, (row) => [keyFn(row)])
  return [...groups.entries()]
    .filter(([, members]) => members.length > 1)
    .map(([key, members]) => ({
      kind,
      reason,
      key,
      count: members.length,
      members: members.map(memberFn),
    }))
}

function personMember(
  row: PersonQualityRow,
  branchNames: Map<string, string>,
): DataQualityDuplicateMember {
  return {
    id: String(row.id),
    name: personDisplayName(row),
    branch: row.branch ? String(row.branch) : null,
    branch_name: branchLabel(row.branch, branchNames),
    phone: row.phone ? String(row.phone) : null,
    email: row.email ? String(row.email) : null,
  }
}

function householdMember(
  row: HouseholdQualityRow,
  branchNames: Map<string, string>,
): DataQualityDuplicateMember {
  return {
    id: String(row.id),
    name: String(row.name ?? 'Unnamed household'),
    branch: row.branch ? String(row.branch) : null,
    branch_name: branchLabel(row.branch, branchNames),
    phone: row.phone ? String(row.phone) : null,
    email: null,
  }
}

function personDuplicateGroups(
  people: PersonQualityRow[],
  branchNames: Map<string, string>,
): DataQualityDuplicateGroup[] {
  const phoneRows = people.filter((row) =>
    normalizePhone(row.phone ?? row.alternate_phone),
  )
  const nameRows = people.filter((row) => row.first_name && row.last_name && row.branch)
  const phone = duplicateGroups(
    phoneRows,
    'person',
    'phone',
    (row) => normalizePhone(row.phone ?? row.alternate_phone),
    (row) => personMember(row, branchNames),
  )
  const name = duplicateGroups(
    nameRows,
    'person',
    'name_branch',
    (row) =>
      `${normalizedName(row.first_name)} ${normalizedName(row.last_name)}|${row.branch}`,
    (row) => personMember(row, branchNames),
  )
  return [...phone, ...name]
}

function householdDuplicateGroups(
  households: HouseholdQualityRow[],
  branchNames: Map<string, string>,
): DataQualityDuplicateGroup[] {
  const phoneRows = households.filter((row) => normalizePhone(row.phone))
  const nameRows = households.filter((row) => normalizedName(row.name) && row.branch)
  const phone = duplicateGroups(
    phoneRows,
    'household',
    'phone',
    (row) => normalizePhone(row.phone),
    (row) => householdMember(row, branchNames),
  )
  const name = duplicateGroups(
    nameRows,
    'household',
    'name_branch',
    (row) => `${normalizedName(row.name)}|${row.branch}`,
    (row) => householdMember(row, branchNames),
  )
  return [...phone, ...name]
}

function buildDuplicateGroups(
  people: PersonQualityRow[],
  households: HouseholdQualityRow[],
  branchNames: Map<string, string>,
): DataQualityDuplicateGroup[] {
  return [
    ...personDuplicateGroups(people, branchNames),
    ...householdDuplicateGroups(households, branchNames),
  ].sort((a, b) => b.count - a.count)
}

function personContactItems(
  people: PersonQualityRow[],
  branchNames: Map<string, string>,
): DataQualityContactItem[] {
  const items: DataQualityContactItem[] = []
  for (const row of people) {
    const phone = String(row.phone ?? row.alternate_phone ?? '').trim()
    const email = String(row.email ?? '').trim()
    if (phone || email) continue
    items.push({
      kind: 'person',
      id: String(row.id),
      name: personDisplayName(row),
      branch: row.branch ? String(row.branch) : null,
      branch_name: branchLabel(row.branch, branchNames),
      issue: 'No phone or email',
      phone: null,
      email: null,
    })
  }
  return items
}

function householdContactItems(
  households: HouseholdQualityRow[],
  branchNames: Map<string, string>,
): DataQualityContactItem[] {
  const items: DataQualityContactItem[] = []
  for (const row of households) {
    if (String(row.phone ?? '').trim()) continue
    items.push({
      kind: 'household',
      id: String(row.id),
      name: String(row.name ?? 'Unnamed household'),
      branch: row.branch ? String(row.branch) : null,
      branch_name: branchLabel(row.branch, branchNames),
      issue: 'No household phone',
      phone: null,
      email: null,
    })
  }
  return items
}

function branchContactItems(branches: BranchQualityRow[]): DataQualityContactItem[] {
  const items: DataQualityContactItem[] = []
  for (const row of branches) {
    const phone = String(row.phone ?? '').trim()
    const email = String(row.email ?? '').trim()
    if (phone && email) continue
    const issue =
      !phone && !email ? 'No phone or email' : !phone ? 'No phone' : 'No email'
    items.push({
      kind: 'branch',
      id: String(row.id),
      name: String(row.name ?? 'Branch'),
      branch: String(row.id),
      branch_name: String(row.name ?? 'Branch'),
      issue,
      phone: phone || null,
      email: email || null,
    })
  }
  return items
}

function buildMissingContactItems(
  people: PersonQualityRow[],
  households: HouseholdQualityRow[],
  branches: BranchQualityRow[],
  branchNames: Map<string, string>,
): DataQualityContactItem[] {
  return [
    ...personContactItems(people, branchNames),
    ...householdContactItems(households, branchNames),
    ...branchContactItems(branches),
  ]
}

function buildIncompleteProfiles(
  people: PersonQualityRow[],
  branchNames: Map<string, string>,
): DataQualityReport['incompleteProfiles'] {
  const items: DataQualityIncompleteItem[] = []
  const fieldCounts = new Map<string, { key: string; label: string; count: number }>()
  for (const row of people) {
    const missing = missingProfileFields(row as unknown as Record<string, unknown>)
    if (missing.length === 0) continue
    items.push({
      id: String(row.id),
      name: personDisplayName(row),
      branch: row.branch ? String(row.branch) : null,
      branch_name: branchLabel(row.branch, branchNames),
      missing_fields: missing.map((field) => field.label),
      missing_count: missing.length,
    })
    for (const field of missing) {
      const entry = fieldCounts.get(field.key) ?? {
        key: field.key,
        label: field.label,
        count: 0,
      }
      entry.count += 1
      fieldCounts.set(field.key, entry)
    }
  }
  items.sort((a, b) => b.missing_count - a.missing_count || a.name.localeCompare(b.name))
  return {
    total: items.length,
    byField: [...fieldCounts.values()].sort((a, b) => b.count - a.count),
    items,
  }
}

interface DataQualityRows {
  people: PersonQualityRow[]
  households: HouseholdQualityRow[]
  branches: BranchQualityRow[]
  missingCoordinates: CoordinateItem[]
}

async function loadQualityRows(
  event: H3Event,
  scope: PortalScope,
): Promise<DataQualityRows> {
  const [peopleRes, householdsRes, branchesRes, missingCoordinates] = await Promise.all([
    listItems<PersonQualityRow>(event, scope, 'people', {
      filter: mergeFilters({ status: { _eq: 'active' } }, scopeFilter(scope)),
      fields: PERSON_FIELDS,
      sort: 'last_name,first_name',
      limit: -1,
    }).catch(() => ({ data: [] as PersonQualityRow[], meta: { total: 0 } })),
    listItems<HouseholdQualityRow>(event, scope, 'households', {
      filter: scopeFilter(scope),
      fields: HOUSEHOLD_FIELDS,
      sort: 'name',
      limit: -1,
    }).catch(() => ({ data: [] as HouseholdQualityRow[], meta: { total: 0 } })),
    listItems<BranchQualityRow>(event, scope, 'branches', {
      filter: mergeFilters({ status: { _eq: 'active' } }, branchCollectionScope(scope)),
      fields: BRANCH_FIELDS,
      sort: 'name',
      limit: -1,
    }).catch(() => ({ data: [] as BranchQualityRow[], meta: { total: 0 } })),
    loadMissingCoordinateItems(event, scope).catch(() => [] as CoordinateItem[]),
  ])
  return {
    people: peopleRes.data,
    households: householdsRes.data,
    branches: branchesRes.data,
    missingCoordinates,
  }
}

function coordinateCounts(items: CoordinateItem[]): Record<CoordinateKind, number> {
  return {
    branch: items.filter((item) => item.kind === 'branch').length,
    bsc: items.filter((item) => item.kind === 'bsc').length,
    school: items.filter((item) => item.kind === 'school').length,
    household: items.filter((item) => item.kind === 'household').length,
    person: items.filter((item) => item.kind === 'person').length,
  }
}

export async function loadDataQualityReport(
  event: H3Event,
  scope: PortalScope,
): Promise<DataQualityReport> {
  const rows = await loadQualityRows(event, scope)
  const branchNames = new Map(
    rows.branches.map((row) => [String(row.id), String(row.name ?? '')]),
  )
  const contacts = buildMissingContactItems(
    rows.people,
    rows.households,
    rows.branches,
    branchNames,
  )
  const groups = buildDuplicateGroups(rows.people, rows.households, branchNames)
  return {
    generatedAt: new Date().toISOString(),
    totals: {
      branches: rows.branches.length,
      people: rows.people.length,
      households: rows.households.length,
    },
    coordinates: {
      total: rows.missingCoordinates.length,
      counts: coordinateCounts(rows.missingCoordinates),
      items: rows.missingCoordinates,
    },
    missingContacts: {
      total: contacts.length,
      people: contacts.filter((item) => item.kind === 'person').length,
      households: contacts.filter((item) => item.kind === 'household').length,
      branches: contacts.filter((item) => item.kind === 'branch').length,
      items: contacts,
    },
    duplicates: {
      totalGroups: groups.length,
      personGroups: groups.filter((group) => group.kind === 'person').length,
      householdGroups: groups.filter((group) => group.kind === 'household').length,
      groups,
    },
    incompleteProfiles: buildIncompleteProfiles(rows.people, branchNames),
  }
}
