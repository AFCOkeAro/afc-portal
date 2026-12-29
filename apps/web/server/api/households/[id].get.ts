import type { Household } from '@afc/shared'
import { listHouseholdLinks } from '../../utils/household-links'
import {
  ageFromDob,
  assertUuidParam,
  branchNames,
  findScopedItem,
  fullName,
  getPortalScope,
  isHidden,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  stripHiddenMany,
  throwStoreUnavailable,
  visibleFields,
} from '../../utils/portal'

const HOUSEHOLD_FIELDS = [
  'id',
  'name',
  'branch',
  'address',
  'address_1',
  'address_2',
  'city',
  'state',
  'zip',
  'country',
  'latitude',
  'longitude',
  'phone',
  'wedding_date',
  'single_parent',
  'household_head',
  'primary_contact',
  'notes',
  'photo_file',
]

const MEMBER_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'preferred_name',
  'gender',
  'date_of_birth',
  'is_minor',
  'phone',
  'branch',
  'bsc',
  'household_role',
  'membership_status',
  'status',
  'photo_file',
]

export interface HouseholdMemberRow {
  id: string
  display_name: string
  first_name: string | null
  has_photo: boolean
  household_role: string | null
  gender: string
  is_minor: boolean | null
  phone: string | null
  branch: string | null
  branch_name?: string | null
  bsc: string | null
  membership_status: string
  status: string
  age: number | null
  is_head: boolean
  /** True when this member is linked from another household (0181). */
  is_additional?: boolean
}

export interface HouseholdDetail extends Household {
  branch_name: string | null
  head_name: string | null
  head_surname: string | null
  spouse_name: string | null
  spouse_surname: string | null
  surname_mismatch: boolean
  branch_ids: string[]
  branch_names: string[]
  mixed_branches: boolean
  member_count: number
  members: HouseholdMemberRow[]
}

export default defineEventHandler(async (event): Promise<HouseholdDetail> => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'households', 'read')

  // AFC-654: validate the shape at the boundary. A bare `1` reaches
  // Directus as `_eq` against a uuid column and comes back a 500 carrying
  // the raw SQL; answer 400 with a named code before any store read.
  const id = assertUuidParam(
    getRouterParam(event, 'id'),
    'household',
    'invalid_household_id',
  )

  // Branch scope here; the household-head own-only grant
  // (data-model-expansion §11) has no session field in the portal yet
  // (`PortalUser` carries no `household`), so it lives in the Directus
  // policy — the same recorded-not-invented precedent as `zone_admin`.
  // AFC-566: core reads hit the 0020 household register (members resolve
  // via the snapshot-owned people table). Map an unreadable store to the
  // named error, never a bare 500; deliberate 4xx pass through untouched.
  let household: Record<string, unknown>
  let members: { data: Record<string, unknown>[] }
  const linkRoleByPerson = new Map<string, string>()
  const primaryIds = new Set<string>()
  try {
    household = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'households',
      id,
      { fields: HOUSEHOLD_FIELDS },
    )

    members = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: mergeFilters({ household: { _eq: id } }, scopeFilter(scope)),
      fields: visibleFields(scope, 'people', MEMBER_FIELDS),
      sort: 'last_name,first_name',
      limit: -1,
    })
    for (const row of members.data) primaryIds.add(String(row.id))
    const links = await listHouseholdLinks(event, {
      householdIds: [id],
      activeOnly: true,
    })
    const linkRows = links.filter((link) => !primaryIds.has(link.person))
    for (const link of linkRows) linkRoleByPerson.set(link.person, link.role)
    if (linkRows.length > 0) {
      const linkedPeople = await listItems<Record<string, unknown>>(
        event,
        scope,
        'people',
        {
          filter: mergeFilters(
            { id: { _in: [...new Set(linkRows.map((link) => link.person))] } },
            scopeFilter(scope),
          ),
          fields: visibleFields(scope, 'people', MEMBER_FIELDS),
          sort: 'last_name,first_name',
          limit: -1,
        },
      )
      members.data.push(...linkedPeople.data)
    }
  } catch (error) {
    // AFC-654: deliberate 4xx (scope 404s, validation) pass through; any
    // 5xx — including an upstream SQL-syntax failure the boundary guard
    // missed — maps to the named store error, never a bare 500. The
    // Directus layer already strips upstream detail from 5xx messages.
    const status = (error as { statusCode?: number })?.statusCode
    if (typeof status === 'number' && status >= 400 && status < 500) throw error
    throwStoreUnavailable(error, 'household_store', '0020')
  }

  const names = await branchNames(event, scope)
  const headId = household.household_head ? String(household.household_head) : null
  let headName: string | null = null
  let headSurname: string | null = null
  if (headId) {
    const head = members.data.find((row) => String(row.id) === headId) as
      Record<string, unknown> | undefined
    if (head) {
      headName = fullName(
        head.first_name as string | null,
        head.last_name as string | null,
        head.preferred_name as string | null | undefined,
      )
      headSurname = String(head.last_name ?? '').trim() || null
    } else {
      const headRow = await listItems<Record<string, unknown>>(event, scope, 'people', {
        filter: mergeFilters({ id: { _eq: headId } }, scopeFilter(scope)),
        fields: ['id', 'first_name', 'last_name', 'preferred_name'],
        limit: 1,
      })
      const found = headRow.data[0]
      if (found) {
        headName = fullName(
          found.first_name as string | null,
          found.last_name as string | null,
          found.preferred_name as string | null | undefined,
        )
        headSurname = String(found.last_name ?? '').trim() || null
      }
    }
  }

  const rows = stripHiddenMany(scope, 'people', members.data).map((row) => ({
    id: String(row.id),
    display_name: fullName(
      row.first_name as string | null,
      row.last_name as string | null,
      row.preferred_name as string | null | undefined,
    ),
    first_name: (row.first_name as string | null) ?? null,
    has_photo: typeof row.photo_file === 'string' && row.photo_file.length > 0,
    gender: String(row.gender ?? 'unspecified'),
    household_role: linkRoleByPerson.has(String(row.id))
      ? (linkRoleByPerson.get(String(row.id)) ?? null)
      : ((row.household_role as string | null) ?? null),
    is_minor: (row.is_minor as boolean | null) ?? null,
    phone: (row.phone as string | null) ?? null,
    branch: (row.branch as string | null) ?? null,
    branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
    bsc: (row.bsc as string | null) ?? null,
    membership_status: String(row.membership_status ?? ''),
    status: String(row.status ?? ''),
    age: isHidden(scope, 'people', 'date_of_birth')
      ? null
      : ageFromDob(row.date_of_birth as string | null | undefined),
    is_head: headId !== null && String(row.id) === headId,
    is_additional: linkRoleByPerson.has(String(row.id)),
  }))
  const spouseRow = members.data.find(
    (row) =>
      primaryIds.has(String(row.id)) &&
      !linkRoleByPerson.has(String(row.id)) &&
      String(row.household_role ?? '') === 'spouse',
  ) as Record<string, unknown> | undefined
  const spouseName = spouseRow
    ? fullName(
        spouseRow.first_name as string | null,
        spouseRow.last_name as string | null,
        spouseRow.preferred_name as string | null | undefined,
      )
    : null
  const spouseSurname = spouseRow
    ? String(spouseRow.last_name ?? '').trim() || null
    : null
  const surnameMismatch = Boolean(
    headSurname &&
    spouseSurname &&
    headSurname.toLowerCase() !== spouseSurname.toLowerCase(),
  )

  const branchIds = [
    ...new Set(
      rows.map((row) => row.branch).filter((branch): branch is string => Boolean(branch)),
    ),
  ]
  const branchNamesList = branchIds
    .map((branchId) => names.get(branchId) ?? branchId)
    .sort((a, b) => a.localeCompare(b))
  return {
    ...(household as unknown as Household),
    id: String(household.id),
    branch_name: household.branch ? (names.get(String(household.branch)) ?? null) : null,
    head_name: headName,
    head_surname: headSurname,
    spouse_name: spouseName,
    spouse_surname: spouseSurname,
    surname_mismatch: surnameMismatch,
    branch_ids: branchIds,
    branch_names: branchNamesList,
    mixed_branches: branchIds.length > 1,
    member_count: rows.length,
    members: rows,
  }
})
