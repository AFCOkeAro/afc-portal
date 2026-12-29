import { directusFetch } from '../../../utils/directus'
import { isTeachingWorker } from '../../../utils/teaching-workers'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

interface ClassRow {
  id: string
  class_name?: string | null
  branch?: string | null
  level?: string | null
  gender?: string | null
  language?: string | null
  age_min?: number | null
  age_max?: number | null
}
interface TeacherPersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  branch?: string | null
  worker_roles?: unknown
  status?: string | null
}

function lagosToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })
}
function lastSundayIso(dateIso: string): string {
  const date = new Date(`${dateIso}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() - date.getUTCDay())
  return date.toISOString().slice(0, 10)
}

/** GET /api/telegram/mini/sunday-school?branch=&date= — class roster + marks. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canSubmitSundaySchool) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot mark Sunday School attendance',
      data: { code: 'forbidden' },
    })
  }
  const query = getQuery(event)
  const branch =
    typeof query.branch === 'string' && query.branch
      ? query.branch
      : (access.branches[0]?.id ?? '')
  if (!branch || !miniBranchInScope(access, branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const rawDate = typeof query.date === 'string' ? query.date : ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? lastSundayIso(rawDate)
    : lastSundayIso(lagosToday())
  const token = access.scope.token
  const classesRes = await directusFetch<{ data: ClassRow[] }>(
    event,
    '/items/sunday_school_classes',
    {
      accessToken: token,
      query: {
        filter: {
          _and: [
            { status: { _eq: 'active' } },
            { _or: [{ branch: { _eq: branch } }, { branch: { _null: true } }] },
          ],
        },
        fields: 'id,class_name,branch,level,gender,language,age_min,age_max',
        sort: 'class_name',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as ClassRow[] }))
  const classes = classesRes.data ?? []
  const classIds = classes.map((row) => String(row.id))
  if (classIds.length === 0) {
    return { data: { branch, date, classes: [], teachers: [] } }
  }
  const [enrolmentsRes, registersRes] = await Promise.all([
    directusFetch<{
      data: Array<{ person: string | null; class: string | null }>
    }>(event, '/items/sunday_school_enrolments', {
      accessToken: token,
      query: {
        filter: { class: { _in: classIds } },
        fields: 'person,class',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{ person: string | null; class: string | null }>,
    })),
    directusFetch<{
      data: Array<{
        id: string
        class: string | null
        teacher_person?: string | null
        teacher_assistant_person?: string | null
        combined_class?: boolean | null
        extended_into_devotional?: boolean | null
      }>
    }>(event, '/items/sunday_school_registers', {
      accessToken: token,
      query: {
        filter: { class: { _in: classIds }, service_date: { _eq: date } },
        fields:
          'id,class,teacher_person,teacher_assistant_person,combined_class,extended_into_devotional',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        class: string | null
        teacher_person?: string | null
        teacher_assistant_person?: string | null
        combined_class?: boolean | null
        extended_into_devotional?: boolean | null
      }>,
    })),
  ])
  const teacherRows = await directusFetch<{ data: TeacherPersonRow[] }>(
    event,
    '/items/people',
    {
      accessToken: token,
      query: {
        filter: {
          _and: [{ branch: { _eq: branch } }, { status: { _neq: 'archived' } }],
        },
        fields: 'id,first_name,last_name,preferred_name,branch,worker_roles,status',
        sort: 'last_name,first_name',
        limit: -1,
      },
    },
  )
    .then((res) => res)
    .catch(() => ({ data: [] as TeacherPersonRow[] }))
  // Filter branch in JS as well as the query for policy-safe branch scoping.
  const teachers = (teacherRows.data ?? [])
    .filter(
      (row) =>
        String(row.branch ?? '') === branch &&
        row.status !== 'archived' &&
        isTeachingWorker(row),
    )
    .map((row) => ({
      id: String(row.id),
      name:
        String(row.preferred_name ?? '') ||
        [row.first_name, row.last_name].filter(Boolean).join(' ') ||
        'Unnamed',
      worker_roles: Array.isArray(row.worker_roles)
        ? row.worker_roles.map((role) => String(role))
        : [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name))

  const registersByClass = new Map(
    (registersRes.data ?? [])
      .filter((row) => row.class)
      .map((row) => [
        String(row.class),
        {
          id: String(row.id),
          teacher_person: row.teacher_person ? String(row.teacher_person) : null,
          teacher_assistant_person: row.teacher_assistant_person
            ? String(row.teacher_assistant_person)
            : null,
          combined_class: row.combined_class === true,
          extended_into_devotional: row.extended_into_devotional === true,
        },
      ]),
  )
  const registerIds = [...registersByClass.values()].map((row) => row.id)
  const marksRes =
    registerIds.length > 0
      ? await directusFetch<{
          data: Array<{
            register: string | null
            person: string | null
            present: boolean | null
          }>
        }>(event, '/items/sunday_school_attendance', {
          accessToken: token,
          query: {
            filter: { register: { _in: registerIds } },
            fields: 'register,person,present',
            limit: -1,
          },
        }).catch(() => ({
          data: [] as Array<{
            register: string | null
            person: string | null
            present: boolean | null
          }>,
        }))
      : {
          data: [] as Array<{
            register: string | null
            person: string | null
            present: boolean | null
          }>,
        }
  const presentByRegister = new Map<string, Set<string>>()
  for (const mark of marksRes.data ?? []) {
    if (!mark.register || !mark.person || mark.present === false) continue
    const set = presentByRegister.get(String(mark.register)) ?? new Set<string>()
    set.add(String(mark.person))
    presentByRegister.set(String(mark.register), set)
  }
  const staffPersonIds = [
    ...new Set(
      [...registersByClass.values()]
        .flatMap((row) => [row.teacher_person, row.teacher_assistant_person])
        .filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        ),
    ),
  ]
  const personIds = [
    ...new Set([
      ...(enrolmentsRes.data ?? [])
        .map((row) => (row.person ? String(row.person) : ''))
        .filter(Boolean),
      ...staffPersonIds,
    ]),
  ]
  const peopleRes =
    personIds.length > 0
      ? await directusFetch<{
          data: Array<{
            id: string
            first_name?: string | null
            last_name?: string | null
            preferred_name?: string | null
          }>
        }>(event, '/items/people', {
          accessToken: token,
          query: {
            filter: { id: { _in: personIds } },
            fields: 'id,first_name,last_name,preferred_name',
            limit: -1,
          },
        }).catch(() => ({
          data: [] as Array<{
            id: string
            first_name?: string | null
            last_name?: string | null
            preferred_name?: string | null
          }>,
        }))
      : {
          data: [] as Array<{
            id: string
            first_name?: string | null
            last_name?: string | null
            preferred_name?: string | null
          }>,
        }
  const names = new Map(
    (peopleRes.data ?? []).map((row) => [
      String(row.id),
      String(row.preferred_name ?? '') ||
        [row.first_name, row.last_name].filter(Boolean).join(' ') ||
        'Unnamed',
    ]),
  )
  const result = classes.map((cls) => {
    const id = String(cls.id)
    const register = registersByClass.get(id) ?? null
    const registerId = register?.id ?? null
    const presentSet = registerId
      ? (presentByRegister.get(registerId) ?? new Set<string>())
      : new Set<string>()
    const teacherName = register?.teacher_person
      ? (names.get(register.teacher_person) ?? null)
      : null
    const assistantName = register?.teacher_assistant_person
      ? (names.get(register.teacher_assistant_person) ?? null)
      : null
    const students = (enrolmentsRes.data ?? [])
      .filter((row) => String(row.class ?? '') === id && row.person)
      .map((row) => ({
        id: String(row.person),
        name: names.get(String(row.person)) ?? 'Unnamed',
        present: presentSet.has(String(row.person)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
    return {
      id,
      name: String(cls.class_name ?? 'Class'),
      level: cls.level ? String(cls.level) : null,
      gender: cls.gender ? String(cls.gender) : 'all',
      language: cls.language ? String(cls.language) : null,
      age_min: typeof cls.age_min === 'number' ? cls.age_min : null,
      age_max: typeof cls.age_max === 'number' ? cls.age_max : null,
      registerId,
      teacher_person: register?.teacher_person ?? null,
      teacher_assistant_person: register?.teacher_assistant_person ?? null,
      combined_class: register?.combined_class === true,
      extended_into_devotional: register?.extended_into_devotional === true,
      teacher_name: teacherName,
      assistant_name: assistantName,
      students,
    }
  })
  return { data: { branch, date, classes: result, teachers } }
})
