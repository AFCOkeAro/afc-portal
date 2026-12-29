import type { Household } from '@afc/shared'
import { listHouseholdLinks } from '../../utils/household-links'
import {
  branchNames,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  resolveZoneAreaBranchIds,
  scopeFilter,
  throwStoreUnavailable,
} from '../../utils/portal'

const HOUSEHOLD_FIELDS = [
  'id',
  'name',
  'branch',
  'address',
  'phone',
  'wedding_date',
  'single_parent',
  'household_head',
  'primary_contact',
  'notes',
  'photo_file',
  'created_at',
]

export interface HouseholdRow extends Household {
  branch_name: string | null
  member_count: number
  /** Head's display name, resolved from the member rows below. */
  head_name: string | null
  /** Distinct member surnames (upper-cased, sorted): how multi-surname
   * families are told apart when the household name only carries the head's. */
  surnames: string[]
  head_surname: string | null
  spouse_surname: string | null
  /** True when the head and spouse carry different surnames. */
  surname_mismatch: boolean
  /** Member branches for reconciliation (distinct > 1 = mixed branches). */
  branch_ids: string[]
  branch_names: string[]
  mixed_branches: boolean
  years_married: number | null
}

function wholeYearsSince(value: unknown): number | null {
  const raw = String(value ?? '')
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const today = new Date()
  let years = today.getUTCFullYear() - year
  if (
    today.getUTCMonth() + 1 < month ||
    (today.getUTCMonth() + 1 === month && today.getUTCDate() < day)
  ) {
    years -= 1
  }
  return years >= 0 && years <= 150 ? years : null
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'households', 'read')

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 25))
  const search =
    typeof query.search === 'string' ? query.search.trim().slice(0, 120) : undefined
  const branch = typeof query.branch === 'string' ? query.branch : undefined
  const zone =
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : undefined
  const area =
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined
  // Zone/area picks resolve to branch ids fail-closed (portal helper):
  // households carry a denormalised zone, but branch resolution keeps one
  // semantics with the people list.
  const pickBranchIds = await resolveZoneAreaBranchIds(event, scope, zone, area)

  // AFC-566: the household read hits a 0020 collection. A missing table
  // and a missing read grant both arrive as DirectusAuthError — map to the
  // named store error, never a bare 500. The member-count read targets the
  // snapshot-owned people table, so it stays inside the same try only for
  // the deliberate-4xx passthrough: a scope 404 from findScopedItem must
  // never be renamed into pending_migration_0020.
  let result: {
    data: Record<string, unknown>[]
    meta: { total: number; page: number; limit: number }
  }
  const counts = new Map<string, number>()
  const surnames = new Map<string, Set<string>>()
  const peopleById = new Map<string, { first: string; last: string }>()
  const membersByHousehold = new Map<
    string,
    Array<{ id: string; last: string; role: string }>
  >()
  const memberBranches = new Map<string, Set<string>>()
  const countedPairs = new Set<string>()
  try {
    result = await listItems<Record<string, unknown>>(event, scope, 'households', {
      filter: mergeFilters(
        branch ? { branch: { _eq: branch } } : undefined,
        pickBranchIds ? { branch: { _in: pickBranchIds } } : undefined,
        scopeFilter(scope),
      ),
      fields: HOUSEHOLD_FIELDS,
      sort: 'name',
      page,
      limit,
      search: search || undefined,
    })

    const ids = result.data.map((row) => String(row.id))
    if (ids.length > 0) {
      const members = await listItems<{
        id: string | number
        household: string | null
        first_name: string | null
        last_name: string | null
        household_role: string | null
        branch: string | null
      }>(event, scope, 'people', {
        filter: mergeFilters(
          { household: { _in: ids } },
          { status: { _eq: 'active' } },
          scopeFilter(scope),
        ),
        fields: [
          'id',
          'household',
          'first_name',
          'last_name',
          'household_role',
          'branch',
        ],
        limit: -1,
      })
      for (const member of members.data) {
        if (!member.household) continue
        const key = String(member.household)
        const personId = String(member.id)
        countedPairs.add(`${key}|${personId}`)
        counts.set(key, (counts.get(key) ?? 0) + 1)
        const memberBranch = member.branch ? String(member.branch) : ''
        if (memberBranch) {
          if (!memberBranches.has(key)) memberBranches.set(key, new Set())
          memberBranches.get(key)?.add(memberBranch)
        }
        const last = String(member.last_name ?? '').trim()
        if (last) {
          if (!surnames.has(key)) surnames.set(key, new Set())
          surnames.get(key)?.add(last)
        }
        peopleById.set(personId, {
          first: String(member.first_name ?? '').trim(),
          last,
        })
        const list = membersByHousehold.get(key) ?? []
        list.push({ id: personId, last, role: String(member.household_role ?? '') })
        membersByHousehold.set(key, list)
      }
      const links = await listHouseholdLinks(event, {
        householdIds: ids,
        activeOnly: true,
      })
      const linkPeopleIds = [...new Set(links.map((link) => link.person))]
      if (linkPeopleIds.length > 0) {
        const linkPeople = await listItems<{
          id: string | number
          first_name: string | null
          last_name: string | null
          branch: string | null
        }>(event, scope, 'people', {
          filter: mergeFilters(
            { id: { _in: linkPeopleIds } },
            { status: { _eq: 'active' } },
            scopeFilter(scope),
          ),
          fields: ['id', 'first_name', 'last_name', 'branch'],
          limit: -1,
        })
        const linkPeopleById = new Map(
          linkPeople.data.map((person) => [
            String(person.id),
            {
              first: String(person.first_name ?? '').trim(),
              last: String(person.last_name ?? '').trim(),
              branch: person.branch ? String(person.branch) : '',
            },
          ]),
        )
        for (const link of links) {
          const pair = `${link.household}|${link.person}`
          const person = linkPeopleById.get(link.person)
          if (!person || countedPairs.has(pair)) continue
          countedPairs.add(pair)
          const key = link.household
          counts.set(key, (counts.get(key) ?? 0) + 1)
          if (person.branch) {
            if (!memberBranches.has(key)) memberBranches.set(key, new Set())
            memberBranches.get(key)?.add(person.branch)
          }
          if (person.last) {
            if (!surnames.has(key)) surnames.set(key, new Set())
            surnames.get(key)?.add(person.last)
          }
          peopleById.set(link.person, person)
        }
      }
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'household_store', '0020')
  }

  const names = await branchNames(event, scope)
  const rows: HouseholdRow[] = result.data.map((row) => {
    const key = String(row.id)
    const headId = row.household_head ? String(row.household_head) : null
    const head = headId ? peopleById.get(headId) : undefined
    const headName = head
      ? [head.first, head.last].filter(Boolean).join(' ') || null
      : null
    const headSurname = head?.last ? head.last : null
    const householdMembers = membersByHousehold.get(key) ?? []
    const spouse = householdMembers.find(
      (member) => member.role === 'spouse' && member.id !== headId && member.last !== '',
    )
    const spouseSurname = spouse?.last ?? null
    const surnameMismatch = Boolean(
      headSurname &&
      spouseSurname &&
      headSurname.toLowerCase() !== spouseSurname.toLowerCase(),
    )
    const householdBranchIds = [...(memberBranches.get(key) ?? [])]
    const householdBranchNames = householdBranchIds
      .map((branchId) => names.get(branchId) ?? branchId)
      .sort((a, b) => a.localeCompare(b))
    return {
      ...(row as unknown as Household),
      id: key,
      branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
      member_count: counts.get(key) ?? 0,
      head_name: headName,
      surnames: [...(surnames.get(key) ?? [])].sort((a, b) => a.localeCompare(b)),
      head_surname: headSurname,
      spouse_surname: spouseSurname,
      surname_mismatch: surnameMismatch,
      branch_ids: householdBranchIds,
      branch_names: householdBranchNames,
      mixed_branches: householdBranchIds.length > 1,
      years_married: wholeYearsSince(row.wedding_date),
    }
  })

  return { data: rows, meta: result.meta }
})
