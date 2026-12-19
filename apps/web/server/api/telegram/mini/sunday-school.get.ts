import { directusFetch } from '../../../utils/directus'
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
        fields: 'id,class_name,branch,level',
        sort: 'class_name',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as ClassRow[] }))
  const classes = classesRes.data ?? []
  const classIds = classes.map((row) => String(row.id))
  if (classIds.length === 0) {
    return { data: { branch, date, classes: [] } }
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
    directusFetch<{ data: Array<{ id: string; class: string | null }> }>(
      event,
      '/items/sunday_school_registers',
      {
        accessToken: token,
        query: {
          filter: { class: { _in: classIds }, service_date: { _eq: date } },
          fields: 'id,class',
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string; class: string | null }> })),
  ])
  const registersByClass = new Map(
    (registersRes.data ?? [])
      .filter((row) => row.class)
      .map((row) => [String(row.class), String(row.id)]),
  )
  const registerIds = [...registersByClass.values()]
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
  const personIds = [
    ...new Set(
      (enrolmentsRes.data ?? [])
        .map((row) => (row.person ? String(row.person) : ''))
        .filter(Boolean),
    ),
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
    const registerId = registersByClass.get(id) ?? null
    const presentSet = registerId
      ? (presentByRegister.get(registerId) ?? new Set<string>())
      : new Set<string>()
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
      registerId,
      students,
    }
  })
  return { data: { branch, date, classes: result } }
})
