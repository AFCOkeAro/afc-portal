import { toProperName } from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import {
  getPortalScope,
  requireCan,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
} from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import { getVisibleDepartment } from '../../../utils/department-purse'
import { loadDepartmentMemberPeople } from '../../../utils/department-engagement'
import {
  canSeeBirthdayAge,
  recurringDates,
  turningAge,
} from '../../../utils/people-celebrations'

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** GET /api/departments/:id/celebrations — group member birthdays & anniversaries. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'read')
  const departmentId = String(getRouterParam(event, 'id') ?? '')
  requirePositionalDepartmentModule(scope, departmentId, 'celebrations')
  const token = await initiativeToken(event)
  try {
    const department = await getVisibleDepartment(event, scope, token, departmentId)
    if (!department) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That group or department was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    const query = getQuery(event)
    const today = new Date()
    const from =
      typeof query.date_from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date_from)
        ? query.date_from
        : isoDate(today)
    const toDefault = new Date(today)
    toDefault.setDate(toDefault.getDate() + 90)
    const to =
      typeof query.date_to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date_to)
        ? query.date_to
        : isoDate(toDefault)

    const members = await loadDepartmentMemberPeople(event, token, departmentId)
    const memberById = new Map(members.map((member) => [member.person_id, member]))

    const showBirthdayAge = canSeeBirthdayAge(scope)
    const birthdays: Array<Record<string, unknown>> = []
    for (const member of members) {
      const raw = String(member.date_of_birth ?? '')
      if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) continue
      const month = Number(raw.slice(5, 7))
      const day = Number(raw.slice(8, 10))
      const birthYear = Number(raw.slice(0, 4))
      for (const iso of recurringDates(month, day, from, to)) {
        birthdays.push({
          id: `birthday:${member.person_id}@${iso}`,
          kind: 'birthday',
          person_id: member.person_id,
          name: member.name,
          role: member.role,
          date: iso,
          turning_age: turningAge(birthYear, iso),
          href: `/people/${member.person_id}`,
        })
      }
    }
    if (!showBirthdayAge) {
      for (const birthday of birthdays) birthday.turning_age = null
    }

    const householdIds = [
      ...new Set(
        members
          .map((member) => member.household ?? '')
          .filter((value): value is string => Boolean(value)),
      ),
    ]
    const householdRows: Array<{
      id: string
      name?: string | null
      wedding_date?: string | null
    }> = []
    for (let i = 0; i < householdIds.length; i += 100) {
      const chunk = householdIds.slice(i, i + 100)
      const res = await directusFetch<{
        data: Array<{ id: string; name?: string | null; wedding_date?: string | null }>
      }>(event, '/items/households', {
        accessToken: token,
        query: {
          filter: { id: { _in: chunk } },
          fields: 'id,name,wedding_date',
          limit: 100,
        },
      }).catch(() => ({ data: [] }))
      householdRows.push(...(res.data ?? []))
    }
    const weddingDateByHousehold = new Map(
      householdRows
        .filter((row) => row.wedding_date)
        .map((row) => [String(row.id), String(row.wedding_date)]),
    )
    const anniversaries: Array<Record<string, unknown>> = []
    for (const row of householdRows) {
      const raw = String(row.wedding_date ?? '')
      if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) continue
      const month = Number(raw.slice(5, 7))
      const day = Number(raw.slice(8, 10))
      const weddingYear = Number(raw.slice(0, 4))
      const householdName = toProperName(row.name ?? '') || 'Household'
      for (const iso of recurringDates(month, day, from, to)) {
        anniversaries.push({
          id: `anniversary:household:${String(row.id)}@${iso}`,
          kind: 'anniversary',
          title: `${householdName} wedding anniversary`,
          date: iso,
          years_married: turningAge(weddingYear, iso),
          href: `/households/${String(row.id)}`,
          source: 'household',
        })
      }
    }

    const memberIds = [...memberById.keys()]
    if (memberIds.length > 0) {
      const marriages = await directusFetch<{
        data: Array<{
          id: string
          brother_person?: string | null
          sister_person?: string | null
          wedding_date?: string | null
        }>
      }>(event, '/items/marriage_cases', {
        accessToken: token,
        query: {
          filter: {
            _or: [
              { brother_person: { _in: memberIds } },
              { sister_person: { _in: memberIds } },
            ],
          },
          fields: 'id,brother_person,sister_person,wedding_date',
          limit: -1,
        },
      }).catch(() => ({ data: [] }))
      const spouseIds = [
        ...new Set(
          (marriages.data ?? [])
            .flatMap((row) => [row.brother_person, row.sister_person])
            .filter((value): value is string => Boolean(value)),
        ),
      ]
      const nameMap = new Map(members.map((member) => [member.person_id, member.name]))
      const missingIds = spouseIds.filter((id) => !nameMap.has(id))
      if (missingIds.length > 0) {
        const peopleRes = await directusFetch<{
          data: Array<{
            id: string
            first_name?: string | null
            last_name?: string | null
            preferred_name?: string | null
          }>
        }>(event, '/items/people', {
          accessToken: token,
          query: {
            filter: { id: { _in: missingIds } },
            fields: 'id,first_name,last_name,preferred_name',
            limit: missingIds.length,
          },
        }).catch(() => ({ data: [] }))
        for (const row of peopleRes.data ?? []) {
          const name =
            [
              toProperName(row.last_name ?? ''),
              toProperName(row.preferred_name || row.first_name || ''),
            ]
              .filter(Boolean)
              .join(' ')
              .trim() || 'Member'
          nameMap.set(String(row.id), name)
        }
      }
      for (const row of marriages.data ?? []) {
        const raw = String(row.wedding_date ?? '')
        if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) continue
        const partners = [row.brother_person, row.sister_person].filter(
          (v): v is string => Boolean(v),
        )
        const coveredByHousehold = partners.some((personId) => {
          const member = memberById.get(personId)
          const householdDate = member?.household
            ? weddingDateByHousehold.get(member.household)
            : undefined
          return householdDate === raw
        })
        if (coveredByHousehold) continue
        const a = row.brother_person
          ? (nameMap.get(String(row.brother_person)) ?? null)
          : null
        const b = row.sister_person
          ? (nameMap.get(String(row.sister_person)) ?? null)
          : null
        const title = a && b ? `${a} & ${b} anniversary` : 'Wedding anniversary'
        const month = Number(raw.slice(5, 7))
        const day = Number(raw.slice(8, 10))
        const weddingYear = Number(raw.slice(0, 4))
        for (const iso of recurringDates(month, day, from, to)) {
          anniversaries.push({
            id: `anniversary:marriage:${String(row.id)}@${iso}`,
            kind: 'anniversary',
            title,
            date: iso,
            years_married: turningAge(weddingYear, iso),
            href: `/marriage-cases/${String(row.id)}`,
            source: 'marriage',
          })
        }
      }
    }
    birthdays.sort((a, b) => String(a.date).localeCompare(String(b.date)))
    anniversaries.sort((a, b) => String(a.date).localeCompare(String(b.date)))
    return {
      data: { birthdays, anniversaries },
      meta: {
        department: {
          id: department.id,
          name: toProperName(department.name),
          department_type: department.department_type,
        },
        window: { from, to },
        member_count: members.length,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_store', '0213')
  }
})
