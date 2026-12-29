/**
 * Sunday School server helpers (board Dec 2026): scoped class reads,
 * strictly-age/gender enrolment checks, denormalised placement, and the
 * students_count sync. Routes stay thin; rules live here once.
 */
import type { H3Event } from 'h3'
import { resolveSundaySchoolAgeBand } from '@afc/shared'
import {
  ageFromDob,
  findScopedItem,
  listItems,
  updateItem,
  type PortalScope,
} from './portal'
import { directusFetch } from './directus'
import { sundaySchoolServerToken } from './teaching-workers'

export const SUNDAY_SCHOOL_CLASS_FIELDS = [
  'id',
  'class_name',
  'branch',
  'zone',
  'area',
  'level',
  'age_min',
  'age_max',
  'language',
  'gender',
  'teacher',
  'students_count',
  'status',
]

export interface SundaySchoolClassRowData {
  id: string
  class_name: string
  branch: string | null
  zone: string | null
  area: string | null
  level: string | null
  age_min: number | null
  age_max: number | null
  language: string | null
  gender: string | null
  teacher: string | null
  students_count: number | null
  status: string | null
}

/**
 * Scope rule mirroring the list route: a branch class is visible to its
 * branch (and above); a null-branch (zone/area) class is visible to every
 * scoped staff account. Outside scope is a 404, never a foreign class.
 */
export function assertSundayClassVisible(
  scope: PortalScope,
  classRow: { branch: string | null },
): void {
  if (classRow.branch && !scope.isArea && !scope.branchIds.includes(classRow.branch)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Class not found in your scope',
      data: { code: 'sunday_school_class_not_found' },
    })
  }
}

export async function findSundayClass(
  event: H3Event,
  scope: PortalScope,
  id: string,
): Promise<SundaySchoolClassRowData> {
  const row = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'sunday_school_classes',
    id,
    {
      fields: SUNDAY_SCHOOL_CLASS_FIELDS,
      scope: scope.isArea
        ? {}
        : {
            _or: [{ branch: { _in: scope.branchIds } }, { branch: { _null: true } }],
          },
    },
  )
  const branch = row.branch ? String(row.branch) : null
  assertSundayClassVisible(scope, { branch })
  return {
    id: String(row.id),
    class_name: String(row.class_name ?? ''),
    branch,
    zone: row.zone ? String(row.zone) : null,
    area: row.area ? String(row.area) : null,
    level: (row.level as string | null) ?? null,
    age_min: row.age_min == null ? null : Number(row.age_min),
    age_max: row.age_max == null ? null : Number(row.age_max),
    language: (row.language as string | null) ?? null,
    gender: (row.gender as string | null) ?? 'all',
    teacher: row.teacher ? String(row.teacher) : null,
    students_count: row.students_count == null ? null : Number(row.students_count),
    status: (row.status as string | null) ?? null,
  }
}

/** Zone/area of a branch row (denormalisation for new classes/registers). */
export async function branchPlacement(
  event: H3Event,
  scope: PortalScope,
  branchId: string | null,
): Promise<{ zone: string | null; area: string | null }> {
  if (!branchId) return { zone: null, area: null }
  try {
    const rows = await listItems<{ zone: string | null; area: string | null }>(
      event,
      scope,
      'branches',
      {
        filter: { id: { _eq: branchId } },
        fields: ['zone', 'area'],
        limit: 1,
      },
    )
    const row = rows.data[0]
    return {
      zone: row?.zone ? String(row.zone) : null,
      area: row?.area ? String(row.area) : null,
    }
  } catch {
    return { zone: null, area: null }
  }
}

/**
 * Strict enrolment (board Dec 2026): age band is compulsory when the
 * class defines one — date of birth must be on record and the person's
 * age must sit inside [age_min, age_max]. Gender-split classes match by
 * recorded gender. Failures are named 422s the UI can show verbatim.
 */
export function assertEnrolmentEligible(
  person: {
    date_of_birth?: string | null
    gender?: string | null
  },
  classRow: Pick<
    SundaySchoolClassRowData,
    'class_name' | 'level' | 'age_min' | 'age_max' | 'gender'
  >,
): number | null {
  const age = ageFromDob(person.date_of_birth ?? null)
  const band = resolveSundaySchoolAgeBand({
    level: classRow.level ?? null,
    age_min: classRow.age_min,
    age_max: classRow.age_max,
  })
  const ageMin = band.age_min ?? null
  const ageMax = band.age_max ?? null
  if ((ageMin != null || ageMax != null) && age === null) {
    throw createError({
      statusCode: 422,
      statusMessage:
        'This class enrols strictly by age and this person has no date of birth on record',
      data: { code: 'dob_required' },
    })
  }
  if (age !== null) {
    if (ageMin != null && age < ageMin) {
      throw createError({
        statusCode: 422,
        statusMessage: `${classRow.class_name} is for ages ${ageMin} and above; this person is ${age}`,
        data: { code: 'age_out_of_band' },
      })
    }
    if (ageMax != null && age > ageMax) {
      throw createError({
        statusCode: 422,
        statusMessage: `${classRow.class_name} is for ages up to ${ageMax}; this person is ${age}`,
        data: { code: 'age_out_of_band' },
      })
    }
  }
  const wants = classRow.gender ?? 'all'
  if (wants !== 'all') {
    const gender = String(person.gender ?? '').toLowerCase()
    if (gender !== wants) {
      throw createError({
        statusCode: 422,
        statusMessage: `${classRow.class_name} is a ${wants === 'male' ? 'boys/men' : 'girls/women'} class`,
        data: { code: 'gender_mismatch' },
      })
    }
  }
  return age
}

/** Person ids currently enrolled in ANY class (join table, 0151, one row per person). */
export async function allEnrolledPersonIds(
  event: H3Event,
  scope: PortalScope,
): Promise<string[]> {
  const rows = await listItems<{ person: string | null }>(
    event,
    scope,
    'sunday_school_enrolments',
    {
      filter: {},
      fields: ['person'],
      limit: -1,
    },
  )
  return [
    ...new Set(
      rows.data
        .map((r) => r.person)
        .filter((v): v is string => typeof v === 'string' && v.length > 0),
    ),
  ]
}

/** Person ids currently enrolled in a class (join table, 0151). */
export async function enrolledPersonIds(
  event: H3Event,
  scope: PortalScope,
  classId: string,
): Promise<string[]> {
  const rows = await listItems<{ person: string | null }>(
    event,
    scope,
    'sunday_school_enrolments',
    {
      filter: { class: { _eq: classId } },
      fields: ['person'],
      limit: -1,
    },
  )
  return rows.data
    .map((r) => r.person)
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
}

/** The current enrolment row for one person, if any. */
export async function findEnrolment(
  event: H3Event,
  scope: PortalScope,
  personId: string,
): Promise<{ id: string; class: string } | null> {
  const rows = await listItems<{ id: string | number; class: string | null }>(
    event,
    scope,
    'sunday_school_enrolments',
    {
      filter: { person: { _eq: personId } },
      fields: ['id', 'class'],
      limit: 1,
    },
  )
  const row = rows.data[0]
  return row ? { id: String(row.id), class: String(row.class ?? '') } : null
}

/** Recompute the denormalised enrolled count for one class (best-effort). */
export async function syncSundayStudentsCount(
  event: H3Event,
  scope: PortalScope,
  classId: string | null,
): Promise<void> {
  if (!classId) return
  try {
    const ids = await enrolledPersonIds(event, scope, classId)
    await updateItem(event, scope, 'sunday_school_classes', classId, {
      students_count: ids.length,
    })
  } catch {
    // Denormalisation only; the enrolment write already landed.
  }
}

/**
 * Mark the same Sunday's Adults Devotional Service as Extended Sunday School
 * when the class register says Sunday School continued into Devotional.
 * Creates the Sunday sheet + devotional session when they do not exist yet;
 * unmarking clears only the Extended Sunday School marker.
 */
export async function syncExtendedSundaySchoolSession(
  event: H3Event,
  register: {
    branch?: string | null
    zone?: string | null
    service_date: string
  },
  extended: boolean,
  userId?: string | null,
): Promise<void> {
  const branch = register.branch ? String(register.branch) : null
  const serviceDate = String(register.service_date ?? '').slice(0, 10)
  if (!branch || !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) return
  try {
    const token = await sundaySchoolServerToken(event)
    let zone = register.zone ? String(register.zone) : null
    if (!zone) {
      const branchRow = await directusFetch<{ data: { zone?: string | null } | null }>(
        event,
        `/items/branches/${branch}`,
        { accessToken: token, query: { fields: 'zone' } },
      ).catch(() => ({ data: null }))
      zone = branchRow.data?.zone ? String(branchRow.data.zone) : null
    }
    const sheets = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/attendance_sheets',
      {
        accessToken: token,
        query: {
          filter: {
            _and: [
              { branch: { _eq: branch } },
              { service_date: { _eq: serviceDate } },
              { kind: { _eq: 'sunday' } },
            ],
          },
          fields: 'id',
          limit: 1,
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    let sheetId = sheets.data[0]?.id ? String(sheets.data[0].id) : null
    if (extended && !sheetId) {
      const now = new Date().toISOString()
      const created = await directusFetch<{ data: { id: string } }>(
        event,
        '/items/attendance_sheets',
        {
          method: 'POST',
          accessToken: token,
          body: {
            branch,
            zone,
            kind: 'sunday',
            service_date: serviceDate,
            source: 'staff',
            submitted_by: userId ?? null,
            created_at: now,
            updated_at: now,
          },
        },
      )
      sheetId = String(created.data.id)
    }
    if (!sheetId) return
    const sessions = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/attendance_sessions',
      {
        accessToken: token,
        query: {
          filter: {
            _and: [
              { sheet_id: { _eq: sheetId } },
              { sheet_service_key: { _eq: 'devotional_adults' } },
            ],
          },
          fields: 'id',
          limit: 1,
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    const sessionId = sessions.data[0]?.id ? String(sessions.data[0].id) : null
    if (sessionId) {
      await directusFetch(event, `/items/attendance_sessions/${sessionId}`, {
        method: 'PATCH',
        accessToken: token,
        body: extended
          ? { special_note: 'Extended Sunday School', is_special: true }
          : { special_note: null, is_special: false, held: true },
      })
      return
    }
    if (!extended) return
    await directusFetch(event, '/items/attendance_sessions', {
      method: 'POST',
      accessToken: token,
      body: {
        branch,
        zone,
        session_date: serviceDate,
        session_type: 'devotional',
        session_name: 'Adults Devotional Service',
        sheet_id: sheetId,
        sheet_service_key: 'devotional_adults',
        held: false,
        is_special: true,
        special_note: 'Extended Sunday School',
        public_visible: false,
        requires_checkout: false,
        headcount_total: 0,
        recorded_at: new Date().toISOString(),
        recorded_by: userId ?? null,
      },
    })
  } catch {
    // Best-effort cross-marking; the register flag itself is already saved.
  }
}
