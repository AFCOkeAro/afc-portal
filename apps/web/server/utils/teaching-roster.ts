import type { H3Event } from 'h3'
import type { TeachingRosterSave } from '@afc/shared'
import {
  branchNames,
  can,
  createItem,
  listItems,
  mergeFilters,
  scopeFilter,
  updateItem,
  type PortalScope,
} from './portal'
import { branchPlacement, SUNDAY_SCHOOL_CLASS_FIELDS } from './sunday-school'
import {
  assertTeachingWorker,
  fetchTeachingWorkers,
  type TeachingWorker,
} from './teaching-workers'

/**
 * Weekly Teaching Roster (batch 60).
 *
 * There is no permanent class teacher: the roster is per Sunday and is built
 * from the existing sunday_school_registers rows (one per class per Sunday).
 * Reading lists every active class in scope with its current teacher and
 * assistant; saving creates registers only for classes that receive an
 * assignment and updates existing registers in place.
 */
export interface TeachingRosterClass {
  id: string
  class_name: string
  branch: string | null
  branch_name: string | null
  zone: string | null
  level: string | null
  age_min: number | null
  age_max: number | null
  language: string | null
  gender: string | null
  students_count: number | null
  register_id: string | null
  teacher_person: string | null
  teacher_assistant_person: string | null
  teacher_name: string | null
  assistant_name: string | null
  combined_class: boolean
  has_register: boolean
}

export interface TeachingRosterPayload {
  service_date: string
  branch: string | null
  classes: TeachingRosterClass[]
  teachers: TeachingWorker[]
  meta: {
    class_count: number
    assigned_count: number
    missing_count: number
  }
}

export interface TeachingRosterSaveResult {
  created: number
  updated: number
  skipped: number
}

export function assertSundayServiceDate(value: string): void {
  const date = new Date(`${value}T12:00:00`)
  if (Number.isNaN(date.getTime()) || date.getDay() !== 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'A Sunday School roster date must be a Sunday',
      data: { code: 'not_a_sunday', fields: { service_date: 'Must be a Sunday' } },
    })
  }
}

function assertBranchScope(scope: PortalScope, branch: string | null): void {
  if (branch && !scope.isArea && !scope.branchIds.includes(branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
}

function classScopeFilter(
  scope: PortalScope,
  branch: string | null,
): Record<string, unknown> | undefined {
  if (branch) return { branch: { _eq: branch } }
  if (scope.isArea) return undefined
  return {
    _or: [{ branch: { _in: scope.branchIds } }, { branch: { _null: true } }],
  }
}

function personName(row: Record<string, unknown>): string {
  return (
    String(row.preferred_name ?? '').trim() ||
    [row.first_name, row.last_name]
      .map((value) => String(value ?? '').trim())
      .filter(Boolean)
      .join(' ') ||
    String(row.id)
  )
}

export async function loadTeachingRoster(
  event: H3Event,
  scope: PortalScope,
  serviceDate: string,
  branch: string | null,
): Promise<TeachingRosterPayload> {
  assertSundayServiceDate(serviceDate)
  assertBranchScope(scope, branch)

  const classesRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'sunday_school_classes',
    {
      filter: mergeFilters(
        { status: { _eq: 'active' } },
        classScopeFilter(scope, branch),
      ),
      fields: SUNDAY_SCHOOL_CLASS_FIELDS,
      sort: 'class_name',
      limit: -1,
    },
  )
  const classRows = classesRes.data
  const classIds = classRows.map((row) => String(row.id))

  const registersByClass = new Map<string, Record<string, unknown>>()
  if (classIds.length > 0) {
    const registers = await listItems<Record<string, unknown>>(
      event,
      scope,
      'sunday_school_registers',
      {
        filter: {
          service_date: { _eq: serviceDate },
          class: { _in: classIds },
        },
        fields: [
          'id',
          'class',
          'service_date',
          'teacher_person',
          'teacher_assistant_person',
          'combined_class',
        ],
        limit: -1,
      },
    )
    for (const row of registers.data) {
      registersByClass.set(String(row.class), row)
    }
  }

  const teachers = await fetchTeachingWorkers(event, scope, branch).catch(() => [])
  const teacherNames = new Map<string, string>(
    teachers.map((teacher) => [teacher.id, teacher.name]),
  )
  const missingIds = [
    ...new Set(
      [...registersByClass.values()]
        .flatMap((row) => [row.teacher_person, row.teacher_assistant_person])
        .filter(
          (value): value is string =>
            typeof value === 'string' && value.length > 0 && !teacherNames.has(value),
        ),
    ),
  ]
  if (missingIds.length > 0) {
    const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: mergeFilters({ id: { _in: missingIds } }, scopeFilter(scope)),
      fields: ['id', 'first_name', 'last_name', 'preferred_name'],
      limit: -1,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const person of people.data) {
      teacherNames.set(String(person.id), personName(person))
    }
  }
  const names = await branchNames(event, scope).catch(() => new Map<string, string>())

  const classes: TeachingRosterClass[] = classRows.map((row) => {
    const id = String(row.id)
    const register = registersByClass.get(id)
    const teacherPerson =
      register && typeof register.teacher_person === 'string'
        ? register.teacher_person
        : null
    const assistantPerson =
      register && typeof register.teacher_assistant_person === 'string'
        ? register.teacher_assistant_person
        : null
    const classBranch = row.branch ? String(row.branch) : null
    return {
      id,
      class_name: String(row.class_name ?? 'Class'),
      branch: classBranch,
      branch_name: classBranch ? (names.get(classBranch) ?? null) : null,
      zone: row.zone ? String(row.zone) : null,
      level: row.level ? String(row.level) : null,
      age_min: row.age_min == null ? null : Number(row.age_min),
      age_max: row.age_max == null ? null : Number(row.age_max),
      language: row.language ? String(row.language) : null,
      gender: row.gender ? String(row.gender) : null,
      students_count: row.students_count == null ? null : Number(row.students_count),
      register_id: register ? String(register.id) : null,
      teacher_person: teacherPerson,
      teacher_assistant_person: assistantPerson,
      teacher_name: teacherPerson ? (teacherNames.get(teacherPerson) ?? null) : null,
      assistant_name: assistantPerson
        ? (teacherNames.get(assistantPerson) ?? null)
        : null,
      combined_class: Boolean(register?.combined_class),
      has_register: Boolean(register),
    }
  })
  const assigned = classes.filter((row) => Boolean(row.teacher_person)).length
  return {
    service_date: serviceDate,
    branch,
    classes,
    teachers,
    meta: {
      class_count: classes.length,
      assigned_count: assigned,
      missing_count: classes.length - assigned,
    },
  }
}

export async function saveTeachingRoster(
  event: H3Event,
  scope: PortalScope,
  input: TeachingRosterSave,
): Promise<TeachingRosterSaveResult> {
  assertSundayServiceDate(input.service_date)
  const branch = input.branch ?? null
  assertBranchScope(scope, branch)

  const assignments = new Map<
    string,
    { teacher_person: string | null; teacher_assistant_person: string | null }
  >()
  for (const assignment of input.assignments) {
    assignments.set(assignment.class, {
      teacher_person: assignment.teacher_person ?? null,
      teacher_assistant_person: assignment.teacher_assistant_person ?? null,
    })
  }
  if (assignments.size === 0) return { created: 0, updated: 0, skipped: 0 }

  const classesRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'sunday_school_classes',
    {
      filter: mergeFilters(
        { status: { _eq: 'active' } },
        classScopeFilter(scope, branch),
      ),
      fields: SUNDAY_SCHOOL_CLASS_FIELDS,
      limit: -1,
    },
  )
  const classes = new Map(classesRes.data.map((row) => [String(row.id), row] as const))
  for (const classId of assignments.keys()) {
    if (!classes.has(classId)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That Sunday School class was not found in your scope',
        data: { code: 'sunday_school_class_not_found' },
      })
    }
  }

  const existingRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'sunday_school_registers',
    {
      filter: {
        service_date: { _eq: input.service_date },
        class: { _in: [...assignments.keys()] },
      },
      fields: ['id', 'class', 'teacher_person', 'teacher_assistant_person'],
      limit: -1,
    },
  )
  const existing = new Map(
    existingRes.data.map((row) => [String(row.class), row] as const),
  )

  let created = 0
  let updated = 0
  let skipped = 0
  for (const [classId, assignment] of assignments) {
    const classRow = classes.get(classId)!
    const teacher = assignment.teacher_person || null
    const assistant = assignment.teacher_assistant_person || null
    if (teacher) await assertTeachingWorker(event, scope, teacher)
    if (assistant) await assertTeachingWorker(event, scope, assistant)
    const register = existing.get(classId)
    if (register) {
      if (!can(scope, 'sunday_school_registers', 'update')) {
        throw createError({
          statusCode: 403,
          statusMessage: 'Your role cannot update Sunday School registers',
          data: { code: 'forbidden' },
        })
      }
      await updateItem(event, scope, 'sunday_school_registers', String(register.id), {
        teacher_person: teacher,
        teacher_assistant_person: assistant,
        updated_at: new Date().toISOString(),
      })
      updated += 1
      continue
    }
    if (!teacher && !assistant) {
      skipped += 1
      continue
    }
    if (!can(scope, 'sunday_school_registers', 'create')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot create Sunday School registers',
        data: { code: 'forbidden' },
      })
    }
    const classBranch = classRow.branch ? String(classRow.branch) : null
    const classZone = classRow.zone ? String(classRow.zone) : null
    const placed = classZone
      ? { zone: classZone }
      : await branchPlacement(event, scope, classBranch)
    await createItem(event, scope, 'sunday_school_registers', {
      class: classId,
      branch: classBranch,
      zone: classZone ?? placed.zone,
      service_date: input.service_date,
      teacher_person: teacher,
      teacher_assistant_person: assistant,
      combined_class: false,
      extended_into_devotional: false,
      notes: null,
      created_by: scope.session.user.id,
    })
    created += 1
  }
  return { created, updated, skipped }
}
