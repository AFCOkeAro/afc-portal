import { getPortalScope, listItems, requireCan, scopeFilter } from '../../utils/portal'
import { campusStudentScopeFilter } from '../../utils/campus'
import { directusFetch } from '../../utils/directus'
import { directusAdminToken } from '../../utils/directus-admin'
import { loadCampusDirectory } from '../../utils/campus-institutions'

interface RawGroup {
  raw: string
  personIds: Set<string>
}

interface ReportRow {
  raw_institution: string
  institution: string | null
  campus: string | null
  status: string
  note: string | null
  reported_by: string | null
  updated_at: string | null
}

function normalize(value: unknown): string {
  return String(value ?? '').trim()
}

/**
 * GET /api/campus/institution-matching — free-text people.institution values
 * grouped for youth-leader matching against the canonical institution/campus
 * directory, with saved match/call reports.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'read')

  const [people, studentRows, directory, reports] = await Promise.all([
    listItems<{ id: string; institution: string | null }>(event, scope, 'people', {
      filter: scopeFilter(scope),
      fields: ['id', 'institution'],
      limit: -1,
    }).catch(() => ({ data: [] as Array<{ id: string; institution: string | null }> })),
    listItems<Record<string, unknown>>(event, scope, 'campus_students', {
      filter: await campusStudentScopeFilter(event, scope, {}),
      fields: ['id', 'person', 'institution', 'campus', 'campus_match_status'],
      limit: -1,
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    loadCampusDirectory(event),
    (async () => {
      try {
        const token = await directusAdminToken(event)
        const res = await directusFetch<{ data: ReportRow[] }>(
          event,
          '/items/campus_match_reports',
          {
            accessToken: token,
            query: {
              fields:
                'raw_institution,institution,campus,status,note,reported_by,updated_at',
              limit: -1,
            },
          },
        )
        return res.data ?? []
      } catch {
        return [] as ReportRow[]
      }
    })(),
  ])

  const groups = new Map<string, RawGroup>()
  const studentIdsByPerson = new Map<string, string[]>()
  for (const student of studentRows.data ?? []) {
    const personId = student.person ? String(student.person) : ''
    if (!personId) continue
    const list = studentIdsByPerson.get(personId) ?? []
    list.push(String(student.id))
    studentIdsByPerson.set(personId, list)
  }
  const studentsById = new Map(
    (studentRows.data ?? []).map((row) => [String(row.id), row]),
  )
  for (const person of people.data ?? []) {
    const raw = normalize(person.institution)
    if (!raw) continue
    const group = groups.get(raw) ?? { raw, personIds: new Set<string>() }
    group.personIds.add(String(person.id))
    groups.set(raw, group)
  }

  const reportsByRaw = new Map(
    reports.map((row) => [normalize(row.raw_institution), row]),
  )
  const rows = [...groups.values()]
    .map((group) => {
      const report = reportsByRaw.get(group.raw) ?? null
      const studentIds = [...group.personIds].flatMap(
        (personId) => studentIdsByPerson.get(personId) ?? [],
      )
      const matched = studentIds.filter((id) => {
        const row = studentsById.get(id)
        return (
          row &&
          (String(row.campus_match_status ?? '') === 'matched' ||
            (row.institution && row.campus))
        )
      }).length
      const needsCall = studentIds.filter(
        (id) => String(studentsById.get(id)?.campus_match_status ?? '') === 'needs_call',
      ).length
      return {
        raw_institution: group.raw,
        student_count: group.personIds.size,
        campus_student_count: studentIds.length,
        matched_count: matched,
        needs_call_count: needsCall,
        institution: report?.institution ?? null,
        campus: report?.campus ?? null,
        status: report?.status ?? (matched > 0 ? 'matched' : 'needs_call'),
        note: report?.note ?? null,
        reported_by: report?.reported_by ?? null,
        updated_at: report?.updated_at ?? null,
      }
    })
    .sort(
      (a, b) =>
        b.student_count - a.student_count ||
        a.raw_institution.localeCompare(b.raw_institution),
    )

  return {
    data: {
      rows,
      institutions: directory,
      meta: {
        raw_institutions: rows.length,
        students: rows.reduce((sum, row) => sum + row.student_count, 0),
        matched: rows.filter((row) => row.status === 'matched').length,
        needs_call: rows.filter((row) => row.status !== 'matched').length,
      },
    },
  }
})
