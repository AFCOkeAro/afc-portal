import {
  AFCF_JAMBITES_URL,
  AFCF_PORTAL_URL,
  CANDIDATE_CHECKLIST_KEYS,
  checklistProgress,
  computeYearOnCampus,
  examBreakdown,
} from '@afc/shared'
import { can, getPortalScope, listItems, requireCan } from '../../../utils/portal'
import {
  campusOutcomeScopeFilter,
  campusStudentScopeFilter,
  CAMPUS_STUDENT_FIELDS,
  EXAM_RESULT_FIELDS,
} from '../../../utils/campus'
import { youthScopeFilter } from '../../../utils/youth-feed'
import { fetchAllScoped, YOUTH_TRACKER_FIELDS } from '../../../utils/youth-trackers'
import { syncYouthProfilesFromPeople } from '../../../utils/youth-profile-sync'
import { fetchAllOfficers } from '../../../utils/youth-officers'

/**
 * GET /api/youth/trackers/overview — headline tracker counts across the
 * scoped youth, exam, campus and POC registers (hub + reports pages).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  await syncYouthProfilesFromPeople(event, scope)

  const youth = await fetchAllScoped(
    event,
    scope,
    'youth_profiles',
    await youthScopeFilter(event, scope, { branch: null, zone: null }),
    YOUTH_TRACKER_FIELDS,
  )

  let campus: Array<Record<string, unknown>> = []
  if (can(scope, 'campus_students', 'read')) {
    try {
      campus = await fetchAllScoped(
        event,
        scope,
        'campus_students',
        await campusStudentScopeFilter(event, scope, {}),
        CAMPUS_STUDENT_FIELDS,
      )
    } catch {
      campus = []
    }
  }

  let results: Array<Record<string, unknown>> = []
  if (can(scope, 'exam_results', 'read')) {
    try {
      results = await fetchAllScoped(
        event,
        scope,
        'exam_results',
        campusOutcomeScopeFilter(scope, ['campus_student', 'person']),
        EXAM_RESULT_FIELDS,
      )
    } catch {
      results = []
    }
  }

  let officersTotal = 0
  if (can(scope, 'youth_officers', 'read')) {
    try {
      officersTotal = (await fetchAllOfficers(event, scope)).length
    } catch {
      officersTotal = 0
    }
  }

  let pocsTotal = 0
  if (can(scope, 'youth_pocs', 'read')) {
    try {
      const res = await listItems<Record<string, unknown>>(event, scope, 'youth_pocs', {
        fields: ['id'],
        limit: 1,
      })
      pocsTotal = res.meta.total
    } catch {
      pocsTotal = 0
    }
  }

  const currentSecondary = youth.filter((row) => {
    const cls = typeof row.secondary_class === 'string' ? row.secondary_class : null
    const education = typeof row.education_level === 'string' ? row.education_level : null
    if (cls === 'completed') return false
    if (education && ['undergraduate', 'postgraduate'].includes(education)) return false
    return cls !== null || education === 'secondary'
  })
  const classCounts: Record<string, number> = {}
  const deptCounts: Record<string, number> = {}
  let secondaryAssigned = 0
  let checklistTotal = 0
  for (const row of currentSecondary) {
    const cls = typeof row.secondary_class === 'string' ? row.secondary_class : null
    const dept =
      typeof row.secondary_department === 'string' ? row.secondary_department : null
    if (cls) {
      classCounts[cls] = (classCounts[cls] ?? 0) + 1
      secondaryAssigned += 1
    } else if (dept) {
      secondaryAssigned += 1
    }
    if (dept) deptCounts[dept] = (deptCounts[dept] ?? 0) + 1
    checklistTotal += checklistProgress(row.checklist).percent
  }
  const checklistAvg = youth.length > 0 ? Math.round(checklistTotal / youth.length) : 0

  const waec = results.filter((row) => row.exam === 'waec')
  const utme = results.filter((row) => row.exam === 'utme')
  const admissions = results.filter((row) => row.exam === 'admission')
  let fiveCredits = 0
  let englishCredit = 0
  let mathsCredit = 0
  for (const row of waec) {
    const b = examBreakdown('waec', row.scores)
    if (b.fiveCredits) fiveCredits += 1
    if (b.englishCredit) englishCredit += 1
    if (b.mathsCredit) mathsCredit += 1
  }
  const utmeTotals = utme
    .map((row) => examBreakdown('utme', row.scores).totalScore)
    .filter((n): n is number => typeof n === 'number' && n > 0)
  const utmeAvg =
    utmeTotals.length > 0
      ? Math.round(utmeTotals.reduce((a, b) => a + b, 0) / utmeTotals.length)
      : 0

  const waecByPerson = new Map<string, boolean>()
  for (const row of waec) {
    if (row.person) {
      waecByPerson.set(String(row.person), examBreakdown('waec', row.scores).fiveCredits)
    }
  }
  const admitted = admissions.filter((row) => row.status === 'admitted').length
  const notAdmitted = admissions.filter((row) => row.status === 'not_admitted').length
  const admissionFiveCredits = admissions.filter(
    (row) => row.person && waecByPerson.get(String(row.person)) === true,
  ).length

  const undergrad = campus.filter(
    (row) => row.level !== 'graduated' && row.status !== 'graduated',
  )
  const gradPipeline = campus.filter(
    (row) =>
      row.status === 'graduated' ||
      row.level === 'graduated' ||
      ['waiting_callup', 'deployed', 'serving', 'completed', 'exempt'].includes(
        String(row.nysc_status ?? ''),
      ),
  )
  const nyscCounts: Record<string, number> = {}
  for (const row of gradPipeline) {
    const status = String(row.nysc_status ?? 'not_deployed')
    nyscCounts[status] = (nyscCounts[status] ?? 0) + 1
  }
  const afcmfLinked = gradPipeline.filter((row) => row.afcmf_linked === true).length
  const checkedIn = undergrad.filter(
    (row) => typeof row.checkin_date === 'string' && row.checkin_date.length > 0,
  ).length

  return {
    data: {
      secondary: {
        total: currentSecondary.length,
        assigned: secondaryAssigned,
        classes: classCounts,
        departments: deptCounts,
      },
      exams: {
        waec: {
          total: waec.length,
          fiveCredits,
          englishCredit,
          mathsCredit,
        },
        utme: { total: utme.length, avgTotal: utmeAvg },
        resultsTotal: results.length - admissions.length,
      },
      admissions: {
        total: admissions.length,
        admitted,
        notAdmitted,
        pending: admissions.length - admitted - notAdmitted,
        fiveCredits: admissionFiveCredits,
      },
      undergraduate: {
        total: undergrad.length,
        checkedIn,
        byLevel: undergrad.reduce<Record<string, number>>((acc, row) => {
          const key = String(row.level ?? 'unknown')
          acc[key] = (acc[key] ?? 0) + 1
          return acc
        }, {}),
        byAdmissionYear: undergrad.reduce<Record<string, number>>((acc, row) => {
          if (row.admission_year == null) return acc
          const key = String(row.admission_year)
          acc[key] = (acc[key] ?? 0) + 1
          return acc
        }, {}),
        byYearOnCampus: undergrad.reduce<Record<string, number>>((acc, row) => {
          const yearOn = computeYearOnCampus(
            row.admission_year == null ? null : Number(row.admission_year),
          )
          if (yearOn == null) return acc
          acc[String(yearOn)] = (acc[String(yearOn)] ?? 0) + 1
          return acc
        }, {}),
        byCampusMatch: undergrad.reduce<Record<string, number>>((acc, row) => {
          const key = String(row.campus_match_status ?? 'unmatched')
          acc[key] = (acc[key] ?? 0) + 1
          return acc
        }, {}),
        campuses: undergrad.reduce<Record<string, number>>((acc, row) => {
          const campus = String(row.campus ?? '').trim()
          if (campus) acc[campus] = (acc[campus] ?? 0) + 1
          return acc
        }, {}),
      },
      graduates: {
        total: gradPipeline.length,
        nysc: nyscCounts,
        afcmfLinked,
      },
      checklists: {
        candidates: youth.length,
        avgPercent: checklistAvg,
        totalItems: CANDIDATE_CHECKLIST_KEYS.length,
      },
      pocs: { total: pocsTotal },
      officers: { total: officersTotal },
      links: { afcf: AFCF_PORTAL_URL, jambites: AFCF_JAMBITES_URL },
    },
  }
})
