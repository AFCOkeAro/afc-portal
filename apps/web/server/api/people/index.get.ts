import { normalizePersonTags } from '@afc/shared'
import type { PersonRow } from '../../../types/portal'
import {
  AGE_BUCKETS,
  dobRangeForBucket,
  profileVerificationCutoff,
  type AgeBucket,
} from '../../utils/people-summary'
import {
  ageFromDob,
  branchNames,
  can,
  departmentLeaderPersonIds,
  getPortalScope,
  isHidden,
  listItems,
  mergeFilters,
  multiQueryValues,
  personIdFilter,
  requireCan,
  scopeFilter,
  stripHidden,
  visibleFields,
  requireZoneInScope,
  scopeZoneIds,
} from '../../utils/portal'

const PERSON_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'preferred_name',
  'other_names',
  'gender',
  'date_of_birth',
  'is_minor',
  'phone',
  'email',
  'address',
  'profile_verified_at',
  'profile_review_pending',
  'profile_review_at',
  'household',
  'branch',
  'membership_status',
  'member_since',
  'created_at',
  'guardian',
  'consent_data',
  'consent_media',
  'consent_signed_at',
  'status',
  'title',
  'suffix',
  'weca_id',
  'life_status',
  'christian_experience',
  'salvation_when',
  'sanctification_when',
  'holy_ghost_baptism_when',
  'water_baptism_when',
  'water_baptism_date',
  'water_baptism_note',
  'music_profile',
  'notes',
  'safeguarding_flag',
  'photo_file',
  'alternate_phone',
  'address_house_number',
  'address_street',
  'address_bus_stop',
  'address_landmark',
  'address_lga',
  'address_city',
  'address_state',
  'address_country',
  'address_latitude',
  'address_longitude',
  'marital_status',
  'marriage_date',
  'occupation',
  'years_experience',
  'employment_status',
  'education_level',
  'primary_level',
  'secondary_level',
  'secondary_department',
  'post_secondary_status',
  'post_secondary_level',
  'sunday_school_class',
  'sunday_school_class_updated_at',
  'education_class_as_of',
  'undergraduate_level',
  'admission_year',
  'course_of_study',
  'institution',
  'graduation_year',
  'post_tertiary_status',
  'tags',
  'worker_roles',
  'hq_worker_id',
  'email_verified_at',
  'phone_verified_at',
  'email_bounced',
  'email_bounced_at',
  'email_bounce_type',
  'email_bounce_reason',
  'member_origin',
  'other_area',
  'other_branch',
  'person_type',
  'professional_status',
]

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'read')
  const deptPersonFilter = personIdFilter(await departmentLeaderPersonIds(event, scope))

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 25))
  const search =
    typeof query.search === 'string' ? query.search.trim().slice(0, 120) : undefined
  // Multi-token search (board Dec 2026): Directus `search` matches the
  // whole phrase in one field, so "John Smith" found nobody. Search the
  // first token server-side, then require every remaining token to appear
  // somewhere in the person's name/contact fields (either order works).
  const searchTokens = search ? search.split(/\s+/).filter(Boolean) : []
  const directusSearch = searchTokens[0] || undefined
  const branch = multiQueryValues(query.branch)
  const sundaySchoolClass =
    typeof query.sunday_school_class === 'string' && query.sunday_school_class !== ''
      ? query.sunday_school_class
      : undefined
  const membershipStatuses = multiQueryValues(query.membership_status)
  const departments = multiQueryValues(query.department)
  const statuses = multiQueryValues(query.status)
  const statusFilter =
    !statuses || statuses.includes('all') ? undefined : { status: { _in: statuses } }
  const eligibleGuardian =
    query.eligible_guardian === '1' || query.eligible_guardian === 'true'
  const guardianNow = new Date()
  const adultCutoff = new Date(
    Date.UTC(
      guardianNow.getUTCFullYear() - 18,
      guardianNow.getUTCMonth(),
      guardianNow.getUTCDate(),
    ),
  )
    .toISOString()
    .slice(0, 10)
  const eligibleGuardianFilter = eligibleGuardian
    ? {
        _and: [
          { status: { _eq: 'active' } },
          {
            _or: [{ is_minor: { _eq: false } }, { is_minor: { _null: true } }],
          },
          {
            _or: [
              { date_of_birth: { _null: true } },
              { date_of_birth: { _lte: adultCutoff } },
            ],
          },
        ],
      }
    : undefined

  // Dashboard deep-link filters (AFC-576): the summary cards link here with
  // ?gender= / ?age_bucket= / ?household=unlinked, so the filtered list must
  // count exactly what the summary counts. Gender is an exact match; the age
  // range is the calendar-exact translation of the bucket (dobRangeForBucket).
  // Each accepts several values (`?gender=male,female`).
  const genders = multiQueryValues(query.gender, {
    allowed: ['male', 'female', 'unspecified'],
    code: 'invalid_gender',
    message: 'gender must be male, female or unspecified',
  })
  const ageBuckets = multiQueryValues(query.age_bucket, {
    allowed: AGE_BUCKETS as readonly string[],
    code: 'invalid_age_bucket',
    message: 'age_bucket must be one of 0-12, 13-17, 18-25, 26-40, 41-60, 60+, unknown',
  })
  const household =
    typeof query.household === 'string' && query.household.length > 0
      ? query.household
      : undefined
  // Zone/area scope (board Dec 2026): people carry only `branch`, so a
  // zone/area pick resolves to branch ids before querying (the dashboard
  // pattern). Foreign picks are 403; unresolvable ones are fail-closed
  // empty, never foreign rows.
  const requestedZone =
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : undefined
  const requestedArea =
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined
  requireZoneInScope(scope, requestedZone, await scopeZoneIds(event, scope))
  if (requestedArea && !scope.isArea && requestedArea !== scope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }
  let pickBranchIds: string[] | undefined
  if (requestedZone || requestedArea) {
    try {
      const picked = await listItems<{ id: string | number }>(event, scope, 'branches', {
        filter: mergeFilters(
          requestedZone ? { zone: { _eq: requestedZone } } : undefined,
          requestedArea ? { area: { _eq: requestedArea } } : undefined,
        ),
        fields: ['id'],
        limit: -1,
      })
      pickBranchIds = picked.data
        .map((row) => String(row.id))
        .filter((id) => scope.isArea || scope.branchIds.includes(id))
    } catch {
      pickBranchIds = []
    }
  }

  // BSC picks (single-filter panel): people carry a `bsc` column; validate
  // the ids to centres inside the caller's branches, fail-closed.
  const bscIds = multiQueryValues(query.bsc)
  let allowedBscIds: string[] | undefined
  if (bscIds && bscIds.length > 0) {
    const allowed = await listItems<{ id: string | number; parent_branch: string }>(
      event,
      scope,
      'bible_study_centres',
      {
        filter: { id: { _in: bscIds } },
        fields: ['id', 'parent_branch'],
        limit: -1,
      },
    )
    allowedBscIds = bscIds.filter((id) => {
      const row = allowed.data.find((r) => String(r.id) === id)
      return (
        scope.isArea ||
        (row !== undefined && scope.branchIds.includes(String(row.parent_branch)))
      )
    })
    if (allowedBscIds.length !== bscIds.length) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That centre is outside your scope',
        data: { code: 'bsc_out_of_scope' },
      })
    }
  }

  // HQ worker-ID lookup (board Dec 2026): staff identify workers by their
  // register number (e.g. "4481"), which text search never matches.
  const hqWorkerId =
    typeof query.hq_worker_id === 'string' && /^\d+$/.test(query.hq_worker_id.trim())
      ? Number(query.hq_worker_id.trim())
      : undefined

  // Annual profile check (AFC-1367 phase 3): the list is the staff report.
  // `due` includes rows that have never been verified, so a new member and a
  // lapsed member appear in the same work queue. Several values union.
  const personTagFilter = normalizePersonTags(multiQueryValues(query.tags) ?? [])
  let tagPersonIds: string[] | undefined
  if (personTagFilter.length > 0) {
    const scanned = await listItems<{ id: string | number; tags: unknown }>(
      event,
      scope,
      'people',
      {
        filter: mergeFilters(scopeFilter(scope), deptPersonFilter),
        fields: ['id', 'tags'],
        limit: -1,
      },
    )
    tagPersonIds = (scanned.data ?? [])
      .filter((row) => {
        const tags = Array.isArray(row.tags) ? row.tags.map((tag) => String(tag)) : []
        return personTagFilter.some((tag) => tags.includes(tag))
      })
      .map((row) => String(row.id))
    if (tagPersonIds.length === 0) {
      return { data: [], meta: { total: 0, page, limit } }
    }
  }
  const profileVerifications = multiQueryValues(query.profile_verification, {
    allowed: ['due', 'verified', 'never'],
    code: 'invalid_profile_verification',
    message: 'profile_verification must be due, verified or never',
  })
  // Member-supplied overwrite review queue (AFC member-claim-review): staff
  // see who still needs a manual check. `pending` and `reviewed` union, so
  // both together mean no filtering — same convention as the other enums.
  const reviewStates = multiQueryValues(query.review_pending, {
    allowed: ['pending', 'reviewed'],
    code: 'invalid_review_pending',
    message: 'review_pending must be pending or reviewed',
  })
  // Suspected-dead contacts (AFC dead-contacts): staff work the addresses
  // and numbers no round-trip ever confirmed. `unverified_email` / phone
  // mean a value is on record but never checked; `verified` means at
  // least one channel checked out.
  const contactStates = multiQueryValues(query.contact_verification, {
    allowed: ['unverified_email', 'unverified_phone', 'verified'],
    code: 'invalid_contact_verification',
    message:
      'contact_verification must be unverified_email, unverified_phone or verified',
  })
  // Hard-bounced email accounts (batch 54): staff find and correct addresses
  // that are blocked from future sends. Several values union.
  const emailBounceStates = multiQueryValues(query.email_bounce, {
    allowed: ['bounced', 'not_bounced'],
    code: 'invalid_email_bounce',
    message: 'email_bounce must be bounced or not_bounced',
  })

  type ContactPredicate = Record<string, unknown>
  const contactPredicates = (states: string[]): ContactPredicate[] => {
    const out: ContactPredicate[] = []
    for (const state of states) {
      if (state === 'unverified_email') {
        out.push({
          _and: [
            { email: { _nnull: true } },
            { email: { _nempty: true } },
            { email_verified_at: { _null: true } },
          ],
        })
      } else if (state === 'unverified_phone') {
        out.push({
          _and: [
            { phone: { _nnull: true } },
            { phone: { _nempty: true } },
            { phone_verified_at: { _null: true } },
          ],
        })
      } else {
        out.push({ email_verified_at: { _nnull: true } })
        out.push({ phone_verified_at: { _nnull: true } })
      }
    }
    return out
  }
  const verificationCutoff = profileVerificationCutoff()

  const SORT_FIELDS = new Set([
    'last_name',
    'first_name',
    'phone',
    'email',
    'branch',
    'membership_status',
    'profile_verified_at',
    'date_of_birth',
    'status',
    'member_since',
    'created_at',
  ])
  const requestedSort = typeof query.sort === 'string' ? query.sort : ''
  const sortParts = requestedSort.split(',').map((part) => part.trim())
  const sortAllowed =
    requestedSort !== '' &&
    sortParts.every((part) => SORT_FIELDS.has(part.replace(/^-/, '')))
  // `recent` is the dashboard deep link: newest records first by creation
  // stamp. Creation order (not member_since) because bulk-imported rows
  // carry no join date and would otherwise all pile up as nulls first.
  const sort =
    requestedSort === 'recent'
      ? '-created_at,last_name'
      : requestedSort === 'first_name'
        ? 'first_name,last_name'
        : sortAllowed
          ? requestedSort
          : 'last_name,first_name'

  const profilePredicate = (entry: string): Record<string, unknown> => {
    if (entry === 'due') {
      return {
        _or: [
          { profile_verified_at: { _null: true } },
          { profile_verified_at: { _lt: verificationCutoff } },
        ],
      }
    }
    if (entry === 'verified') return { profile_verified_at: { _gte: verificationCutoff } }
    return { profile_verified_at: { _null: true } }
  }

  // Department filter resolves through the `people_departments` junction, so
  // a caller who may read people but not departments gets no silent widening:
  // the department read is required before the junction is consulted.
  let departmentPersonIds: string[] | undefined
  if (departments) {
    requireCan(scope, 'departments', 'read')
    const links = await listItems<{ id: string | number; people: string | null }>(
      event,
      scope,
      'people_departments',
      {
        filter: {
          _and: [{ departments: { _in: departments } }, { status: { _eq: 'active' } }],
        },
        fields: ['id', 'people'],
        limit: -1,
      },
    )
    departmentPersonIds = [
      ...new Set(
        links.data
          .map((link) => link.people)
          .filter((value): value is string => typeof value === 'string'),
      ),
    ]
    if (departmentPersonIds.length === 0) {
      return { data: [], meta: { total: 0, page, limit } }
    }
  }

  const result = await listItems<PersonRow>(event, scope, 'people', {
    filter: mergeFilters(
      statusFilter,
      eligibleGuardianFilter,
      membershipStatuses ? { membership_status: { _in: membershipStatuses } } : undefined,
      branch ? { branch: { _in: branch } } : undefined,
      sundaySchoolClass ? { sunday_school_class: { _eq: sundaySchoolClass } } : undefined,
      genders ? { gender: { _in: genders } } : undefined,
      ageBuckets
        ? {
            _or: ageBuckets.map((bucket) => ({
              date_of_birth: dobRangeForBucket(bucket as AgeBucket),
            })),
          }
        : undefined,
      household
        ? household === 'unlinked'
          ? { household: { _null: true } }
          : household === 'linked'
            ? { household: { _nnull: true } }
            : { household: { _eq: household } }
        : undefined,
      departmentPersonIds ? { id: { _in: departmentPersonIds } } : undefined,
      hqWorkerId !== undefined ? { hq_worker_id: { _eq: hqWorkerId } } : undefined,
      pickBranchIds ? { branch: { _in: pickBranchIds } } : undefined,
      allowedBscIds ? { bsc: { _in: allowedBscIds } } : undefined,
      tagPersonIds ? { id: { _in: tagPersonIds } } : undefined,
      profileVerifications
        ? { _or: profileVerifications.map(profilePredicate) }
        : undefined,
      reviewStates &&
        !(reviewStates.includes('pending') && reviewStates.includes('reviewed'))
        ? {
            profile_review_pending: {
              _eq: reviewStates.includes('pending'),
            },
          }
        : undefined,
      contactStates && contactStates.length > 0
        ? {
            _or: contactPredicates(contactStates),
          }
        : undefined,
      emailBounceStates &&
        !(
          emailBounceStates.includes('bounced') &&
          emailBounceStates.includes('not_bounced')
        )
        ? emailBounceStates.includes('bounced')
          ? { email_bounced: { _eq: true } }
          : {
              _or: [
                { email_bounced: { _eq: false } },
                { email_bounced: { _null: true } },
              ],
            }
        : undefined,
      deptPersonFilter,
      scopeFilter(scope),
    ),
    fields: visibleFields(scope, 'people', PERSON_FIELDS),
    sort,
    page: searchTokens.length > 1 ? 1 : page,
    limit: searchTokens.length > 1 ? -1 : limit,
    search: directusSearch,
  })

  const names = await branchNames(event, scope)
  // Apply remaining search tokens in memory (see searchTokens above).
  let workingData = result.data
  let workingTotal: number | undefined
  if (searchTokens.length > 1) {
    const needles = searchTokens.map((t) => t.toLowerCase())
    workingData = result.data.filter((row) => {
      const record = row as unknown as Record<string, unknown>
      const haystack = [
        record.first_name,
        record.last_name,
        record.preferred_name,
        record.other_names,
        record.email,
        record.phone,
        record.alternate_phone,
      ]
        .map((v) => String(v ?? '').toLowerCase())
        .join(' ')
      return needles.every((needle) => haystack.includes(needle))
    })
    workingTotal = workingData.length
    workingData = workingData.slice((page - 1) * limit, page * limit)
  }
  const rows = workingData.map((row) => {
    const record = row as unknown as Record<string, unknown>
    return stripHidden(scope, 'people', {
      ...record,
      id: String(record.id),
      branch_name: record.branch ? (names.get(String(record.branch)) ?? null) : null,
      age: isHidden(scope, 'people', 'date_of_birth')
        ? null
        : ageFromDob(record.date_of_birth as string | null | undefined),
    }) as unknown as PersonRow
  })

  // Department enrichment (board Dec 2026): active department names per
  // person for the list's Department column/export. Best-effort: callers
  // without both junction grants simply get empty lists, never an error.
  if (
    rows.length > 0 &&
    can(scope, 'people_departments', 'read') &&
    can(scope, 'departments', 'read')
  ) {
    try {
      const personIds = rows.map((row) => row.id)
      const links = await listItems<{
        people: string | null
        departments: string | null
      }>(event, scope, 'people_departments', {
        filter: {
          _and: [{ people: { _in: personIds } }, { status: { _eq: 'active' } }],
        },
        fields: ['people', 'departments'],
        limit: -1,
      })
      const departmentIds = [
        ...new Set(
          links.data
            .map((link) => link.departments)
            .filter(
              (value): value is string => typeof value === 'string' && value.length > 0,
            ),
        ),
      ]
      const departmentsById = new Map<
        string,
        { name: string; parent_department: string | null }
      >()
      if (departmentIds.length > 0) {
        const departments = await listItems<{
          id: string | number
          name: string
          parent_department?: string | null
        }>(event, scope, 'departments', {
          filter: { id: { _in: departmentIds } },
          fields: ['id', 'name', 'parent_department'],
          limit: departmentIds.length,
        })
        for (const department of departments.data) {
          departmentsById.set(String(department.id), {
            name: department.name,
            parent_department: department.parent_department
              ? String(department.parent_department)
              : null,
          })
        }
      }
      const byPersonIds = new Map<string, string[]>()
      for (const link of links.data) {
        if (!link.people || !link.departments) continue
        const departmentId = String(link.departments)
        if (!departmentsById.has(departmentId)) continue
        const list = byPersonIds.get(String(link.people)) ?? []
        if (!list.includes(departmentId)) list.push(departmentId)
        byPersonIds.set(String(link.people), list)
      }
      for (const row of rows) {
        const linkedIds = byPersonIds.get(row.id) ?? []
        const linkedSet = new Set(linkedIds)
        const names: string[] = []
        for (const departmentId of linkedIds) {
          const department = departmentsById.get(departmentId)
          if (!department) continue
          // Branch ministry children mirror their area parent (0245). When
          // both links exist, show the parent unit once, not "X" and "X — Branch".
          if (
            department.parent_department &&
            linkedSet.has(department.parent_department) &&
            departmentsById.has(department.parent_department)
          ) {
            continue
          }
          if (!names.includes(department.name)) names.push(department.name)
        }
        row.department_names = names.sort((a, b) => a.localeCompare(b))
      }
    } catch {
      // Enrichment only: the list itself already succeeded.
    }
  }

  return {
    data: rows,
    meta:
      workingTotal === undefined ? result.meta : { ...result.meta, total: workingTotal },
  }
})
