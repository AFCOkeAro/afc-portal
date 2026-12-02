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
  getPortalScope,
  isHidden,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  stripHidden,
  visibleFields,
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
  'household',
  'branch',
  'membership_status',
  'member_since',
  'guardian',
  'consent_data',
  'consent_media',
  'consent_signed_at',
  'status',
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
  'member_origin',
  'other_area',
  'other_branch',
  'person_type',
  'professional_status',
]

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'read')

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 25))
  const search =
    typeof query.search === 'string' ? query.search.trim().slice(0, 120) : undefined
  const branch = typeof query.branch === 'string' ? query.branch : undefined
  const membershipStatus =
    typeof query.membership_status === 'string' ? query.membership_status : undefined
  const department =
    typeof query.department === 'string' && query.department.length > 0
      ? query.department
      : undefined
  const status =
    query.status === 'all'
      ? undefined
      : query.status === 'archived'
        ? 'archived'
        : 'active'

  // Dashboard deep-link filters (AFC-576): the summary cards link here with
  // ?gender= / ?age_bucket= / ?household=unlinked, so the filtered list must
  // count exactly what the summary counts. Gender is an exact match; the age
  // range is the calendar-exact translation of the bucket (dobRangeForBucket).
  const gender =
    typeof query.gender === 'string' && query.gender.length > 0 ? query.gender : undefined
  if (gender && gender !== 'male' && gender !== 'female' && gender !== 'unspecified') {
    throw createError({
      statusCode: 400,
      statusMessage: 'gender must be male, female or unspecified',
      data: { code: 'invalid_gender' },
    })
  }
  const ageBucket =
    typeof query.age_bucket === 'string' && query.age_bucket.length > 0
      ? query.age_bucket
      : undefined
  if (ageBucket && !(AGE_BUCKETS as readonly string[]).includes(ageBucket)) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'age_bucket must be one of 0-12, 13-17, 18-25, 26-40, 41-60, 60+, unknown',
      data: { code: 'invalid_age_bucket' },
    })
  }
  const household =
    typeof query.household === 'string' && query.household.length > 0
      ? query.household
      : undefined

  // Annual profile check (AFC-1367 phase 3): the list is the staff report.
  // `due` includes rows that have never been verified, so a new member and a
  // lapsed member appear in the same work queue.
  const profileVerification =
    typeof query.profile_verification === 'string' &&
    ['due', 'verified', 'never'].includes(query.profile_verification)
      ? query.profile_verification
      : undefined
  if (query.profile_verification && !profileVerification) {
    throw createError({
      statusCode: 400,
      statusMessage: 'profile_verification must be due, verified or never',
      data: { code: 'invalid_profile_verification' },
    })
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
  ])
  const requestedSort = typeof query.sort === 'string' ? query.sort : ''
  const sortParts = requestedSort.split(',').map((part) => part.trim())
  const sortAllowed =
    requestedSort !== '' &&
    sortParts.every((part) => SORT_FIELDS.has(part.replace(/^-/, '')))
  const sort =
    requestedSort === 'recent'
      ? 'member_since:desc,last_name'
      : requestedSort === 'first_name'
        ? 'first_name,last_name'
        : sortAllowed
          ? requestedSort
          : 'last_name,first_name'

  // Department filter resolves through the `people_departments` junction, so
  // a caller who may read people but not departments gets no silent widening:
  // the department read is required before the junction is consulted.
  let departmentPersonIds: string[] | undefined
  if (department) {
    requireCan(scope, 'departments', 'read')
    const links = await listItems<{ id: string | number; people: string | null }>(
      event,
      scope,
      'people_departments',
      {
        filter: {
          _and: [{ departments: { _eq: department } }, { status: { _eq: 'active' } }],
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
      status ? { status: { _eq: status } } : undefined,
      membershipStatus ? { membership_status: { _eq: membershipStatus } } : undefined,
      branch ? { branch: { _eq: branch } } : undefined,
      gender ? { gender: { _eq: gender } } : undefined,
      ageBucket
        ? { date_of_birth: dobRangeForBucket(ageBucket as AgeBucket) }
        : undefined,
      household
        ? household === 'unlinked'
          ? { household: { _null: true } }
          : { household: { _eq: household } }
        : undefined,
      departmentPersonIds ? { id: { _in: departmentPersonIds } } : undefined,
      profileVerification === 'due'
        ? {
            _or: [
              { profile_verified_at: { _null: true } },
              { profile_verified_at: { _lt: verificationCutoff } },
            ],
          }
        : profileVerification === 'verified'
          ? { profile_verified_at: { _gte: verificationCutoff } }
          : profileVerification === 'never'
            ? { profile_verified_at: { _null: true } }
            : undefined,
      scopeFilter(scope),
    ),
    fields: visibleFields(scope, 'people', PERSON_FIELDS),
    sort,
    page,
    limit,
    search: search || undefined,
  })

  const names = await branchNames(event, scope)
  const rows = result.data.map((row) => {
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

  return { data: rows, meta: result.meta }
})
