/**
 * Youth education trackers (Dec 2026): shared vocabularies, the candidate
 * checklist template (from the YDD WAEC/UTME checklist) and the WAEC/UTME
 * result-breakdown helper. Used by the portal routes and tracker pages so
 * the credit rules and checklist keys have one definition.
 */

export const YOUTH_SECONDARY_CLASSES = [
  'jss1',
  'jss2',
  'jss3',
  'ss1',
  'ss2',
  'ss3',
  'completed',
] as const

export type YouthSecondaryClass = (typeof YOUTH_SECONDARY_CLASSES)[number]

export const YOUTH_SECONDARY_CLASS_LABELS: Record<string, string> = {
  jss1: 'JSS 1',
  jss2: 'JSS 2',
  jss3: 'JSS 3',
  ss1: 'SS 1',
  ss2: 'SS 2',
  ss3: 'SS 3',
  completed: 'Completed secondary',
}

export const YOUTH_SECONDARY_DEPARTMENTS = [
  'science',
  'arts',
  'commerce',
  'technical',
  'general',
] as const

export type YouthSecondaryDepartment = (typeof YOUTH_SECONDARY_DEPARTMENTS)[number]

export const YOUTH_SECONDARY_DEPARTMENT_LABELS: Record<string, string> = {
  science: 'Science',
  arts: 'Arts',
  commerce: 'Commerce',
  technical: 'Technical',
  general: 'General',
}

export const YOUTH_CANDIDATE_STATUSES = [
  'no_admission',
  'awaiting',
  'deferred',
  'undergraduate',
] as const

export type YouthCandidateStatus = (typeof YOUTH_CANDIDATE_STATUSES)[number]

export const YOUTH_CANDIDATE_STATUS_LABELS: Record<string, string> = {
  no_admission: 'No Admission',
  awaiting: 'Awaiting',
  deferred: 'Deferred',
  undergraduate: 'Undergraduate',
}

export const YOUTH_EXAM_BODIES = [
  'waec',
  'neco',
  'gce',
  'nabteb',
  'jamb',
  'other',
] as const

export const YOUTH_EXAM_BODY_LABELS: Record<string, string> = {
  waec: 'WAEC',
  neco: 'NECO',
  gce: 'GCE',
  nabteb: 'NABTEB',
  jamb: 'JAMB',
  other: 'Other',
}

export const UNDERGRADUATE_CONTACT_MODES = ['call', 'chat', 'visit', 'other'] as const

export const UNDERGRADUATE_CONTACT_MODE_LABELS: Record<string, string> = {
  call: 'Call',
  chat: 'Chat',
  visit: 'Visit',
  other: 'Other',
}

/** Simple school-leaver assessment grade helper (score/max -> letter). */
export function schoolLeaverGrade(
  score: number | null | undefined,
  maxScore: number | null | undefined,
): string {
  if (score == null || maxScore == null || maxScore <= 0) return ''
  const pct = (Number(score) / Number(maxScore)) * 100
  if (pct >= 80) return 'A'
  if (pct >= 70) return 'B'
  if (pct >= 60) return 'C'
  if (pct >= 50) return 'D'
  if (pct >= 45) return 'E'
  return 'F'
}

/**
 * POCs are liaison officers (not tutors): they follow up students across the
 * branches in a zone to complete the candidate checklist and assist with
 * admission/registration. Tutors live in the coaching/facilitator surfaces.
 */
export const YOUTH_POC_ROLES = [
  'zonal_rep',
  'branch_youth_leader',
  'coordinator',
  'admissions_officer',
  'checklist_liaison',
  'tech_assistant',
  'other',
] as const

export type YouthPocRole = (typeof YOUTH_POC_ROLES)[number]

export const YOUTH_POC_ROLE_LABELS: Record<string, string> = {
  zonal_rep: 'Zonal representative (POC)',
  branch_youth_leader: 'Branch youth leader (POC)',
  coordinator: 'Zonal coordinator (POC)',
  admissions_officer: 'Admissions & registration officer',
  checklist_liaison: 'Checklist liaison officer',
  tech_assistant: 'Tech assistant',
  other: 'Other',
}

export const YOUTH_POC_STATUSES = ['active', 'inactive'] as const

/** Youth officers: Area (5 roles), Zone/Branch (3 major roles). */
/** Youth profile leadership dropdown (Dec 2026): the three branch/zone roles. */
export const YOUTH_LEADERSHIP_ROLES = ['Youth Leader', 'Secretary', 'C&E'] as const

export function youthLeadershipRoleLabel(value: unknown): string {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  const lower = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
  if (lower === 'youth_leader' || lower === 'youth_leader_') return 'Youth Leader'
  if (lower === 'secretary') return 'Secretary'
  if (
    lower === 'c_and_e' ||
    lower === 'c_e' ||
    lower === 'care_empowerment' ||
    lower === 'care_and_empowerment' ||
    lower.includes('care') ||
    lower === 'ce'
  )
    return 'C&E'
  return raw
}

export const YOUTH_OFFICER_ROLES = [
  'youth_head',
  'youth_leader',
  'secretary',
  'care_empowerment',
  'outreach',
  'youth_usher',
] as const

export type YouthOfficerRole = (typeof YOUTH_OFFICER_ROLES)[number]

export const YOUTH_OFFICER_ROLE_LABELS: Record<string, string> = {
  youth_head: 'Youth Head',
  youth_leader: 'Youth Leader',
  secretary: 'Secretary',
  care_empowerment: 'Care and Empowerment',
  outreach: 'Outreach',
  youth_usher: 'Youth Usher',
}

export const YOUTH_OFFICER_SCOPES = ['area', 'zone', 'branch'] as const
export type YouthOfficerScope = (typeof YOUTH_OFFICER_SCOPES)[number]
export const YOUTH_OFFICER_SCOPE_LABELS: Record<string, string> = {
  area: 'Area',
  zone: 'Zone',
  branch: 'Branch',
}

/** Branch and Zone share the three major officers; Area adds two. */
export const YOUTH_OFFICER_SCOPE_ROLES: Record<
  YouthOfficerScope,
  readonly YouthOfficerRole[]
> = {
  branch: ['youth_leader', 'secretary', 'care_empowerment', 'youth_usher'],
  zone: ['youth_leader', 'secretary', 'care_empowerment', 'youth_usher'],
  area: ['youth_head', 'youth_leader', 'secretary', 'care_empowerment', 'outreach'],
}

export const YOUTH_OFFICER_STATUSES = ['active', 'acting', 'inactive'] as const
export const YOUTH_OFFICER_STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  acting: 'Acting',
  inactive: 'Inactive',
}

/** Official AFCF / YDD portal links (external, opened in a new tab). */
export const AFCF_PORTAL_URL = 'https://afcf-portal.afmweca.org'
export const AFCF_JAMBITES_URL = 'https://afcf-portal.afmweca.org/jambites'
export const YDD_YOUTH_URL = 'https://youth.afmweca.org'

/* ---------------- WAEC / UTME breakdown ---------------- */

export const WAEC_GRADES = ['A1', 'B2', 'B3', 'C4', 'C5', 'C6', 'D7', 'E8', 'F9'] as const

/** WAEC credit grades: A1–C6. */
export const WAEC_CREDIT_GRADES = ['A1', 'B2', 'B3', 'C4', 'C5', 'C6'] as const

/**
 * Uniform subject vocabulary shared by WAEC/UTME entry, tutors/POCs,
 * school-leaver facilitators, timetable slots and assessments. Keep one
 * list so every dropdown in the youth trackers offers the same subjects.
 */
export const YOUTH_SUBJECTS = [
  'English Language',
  'Use of English',
  'Mathematics',
  'Biology',
  'Chemistry',
  'Physics',
  'Agricultural Science',
  'Economics',
  'Government',
  'Literature-in-English',
  'Christian Religious Studies',
  'Islamic Studies',
  'Civic Education',
  'Geography',
  'Commerce',
  'Financial Accounting',
  'Further Mathematics',
  'Yoruba Language',
  'Igbo Language',
  'French',
  'Marketing',
  'Technical Drawing',
  'Food and Nutrition',
  'Computer Studies',
  'Data Processing',
  'Visual Art',
  'Music',
  'Physical and Health Education',
  'Home Economics',
  'Basic Electricity',
  'Book Keeping',
  'Office Practice',
] as const

export type YouthSubject = (typeof YOUTH_SUBJECTS)[number]

/** Backwards-compatible aliases: all surfaces draw from the same list. */
export const WAEC_SUBJECT_SUGGESTIONS: readonly string[] = YOUTH_SUBJECTS
export const UTME_SUBJECT_SUGGESTIONS: readonly string[] = YOUTH_SUBJECTS

/** Maximum subject entries allowed per exam result. */
export const YOUTH_EXAM_MAX_SUBJECTS = {
  waec: 9,
  utme: 4,
} as const

/** Compulsory subject names enforced on save. */
export const YOUTH_EXAM_COMPULSORY_SUBJECTS = {
  waec: ['English Language', 'Mathematics'],
  utme: ['Use of English'],
} as const

export function examMaxSubjects(exam: string): number {
  return exam === 'utme' ? YOUTH_EXAM_MAX_SUBJECTS.utme : YOUTH_EXAM_MAX_SUBJECTS.waec
}

export function examCompulsorySubjects(exam: string): readonly string[] {
  return exam === 'utme'
    ? YOUTH_EXAM_COMPULSORY_SUBJECTS.utme
    : YOUTH_EXAM_COMPULSORY_SUBJECTS.waec
}

export function isCompulsoryExamSubject(exam: string, subject: string): boolean {
  const needle = subject.trim().toLowerCase()
  return examCompulsorySubjects(exam).some(
    (required) => required.toLowerCase() === needle,
  )
}

export interface ExamSubjectRow {
  subject: string
  grade?: string
  score?: number
  credit?: boolean
}

export interface ExamBreakdown {
  exam: string
  subjects: ExamSubjectRow[]
  subjectCount: number
  credits: number
  englishCredit: boolean
  mathsCredit: boolean
  /** True when the candidate has 5+ credits including English and Maths. */
  fiveCredits: boolean
  totalScore: number | null
}

export function waecIsCredit(grade: string | null | undefined): boolean {
  if (!grade) return false
  return (WAEC_CREDIT_GRADES as readonly string[]).includes(grade.toUpperCase())
}

function isEnglish(subject: string): boolean {
  return /english/i.test(subject)
}

function isMaths(subject: string): boolean {
  return /math/i.test(subject)
}

/**
 * Parse `exam_results.scores` (structured `{ subjects: [...] }` or legacy
 * flat key/value maps) into a normalized breakdown with WAEC credit rules.
 */
export function examBreakdown(exam: string, raw: unknown): ExamBreakdown {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}

  let subjects: ExamSubjectRow[] = []
  const sourceSubjects = Array.isArray(obj.subjects) ? obj.subjects : null
  if (sourceSubjects) {
    subjects = sourceSubjects
      .map((entry): ExamSubjectRow | null => {
        if (!entry || typeof entry !== 'object') return null
        const row = entry as Record<string, unknown>
        const subject = String(row.subject ?? row.name ?? '').trim()
        if (!subject) return null
        if (exam === 'waec') {
          const grade = String(row.grade ?? '')
            .trim()
            .toUpperCase()
          return { subject, grade, credit: waecIsCredit(grade) }
        }
        if (exam === 'utme') {
          const score = Number(row.score)
          return { subject, score: Number.isFinite(score) ? score : 0 }
        }
        return { subject }
      })
      .filter((entry): entry is ExamSubjectRow => entry !== null)
  } else {
    // Legacy or hand-entered shapes: { subject: 'A1' } for WAEC,
    // { subject: 65 } for UTME.
    const skipKeys = new Set(['course', 'institution', 'remarks', 'note'])
    subjects = Object.entries(obj)
      .filter(([key]) => !skipKeys.has(key))
      .map(([key, value]): ExamSubjectRow | null => {
        const subject = key.trim()
        if (!subject) return null
        if (typeof value === 'string' && value.trim() !== '') {
          if (exam === 'waec') {
            const grade = value.trim().toUpperCase()
            return { subject, grade, credit: waecIsCredit(grade) }
          }
          return { subject }
        }
        if (typeof value === 'number' && Number.isFinite(value)) {
          if (exam === 'utme') return { subject, score: value }
          return { subject, score: value }
        }
        return null
      })
      .filter((entry): entry is ExamSubjectRow => entry !== null)
  }

  const credits = subjects.filter((s) => s.credit === true).length
  const englishCredit = subjects.some((s) => s.credit === true && isEnglish(s.subject))
  const mathsCredit = subjects.some((s) => s.credit === true && isMaths(s.subject))
  const utmeScores = subjects
    .map((s) => s.score)
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
  const totalScore =
    exam === 'utme' && utmeScores.length > 0
      ? utmeScores.reduce((acc, n) => acc + n, 0)
      : null

  return {
    exam,
    subjects,
    subjectCount: subjects.length,
    credits,
    englishCredit,
    mathsCredit,
    fiveCredits: credits >= 5 && englishCredit && mathsCredit,
    totalScore,
  }
}

/** Campus institution/campus matching states (batch 78). */
export const CAMPUS_INSTITUTION_MATCH_STATUSES = [
  'unmatched',
  'matched',
  'needs_call',
] as const
export type CampusInstitutionMatchStatus =
  (typeof CAMPUS_INSTITUTION_MATCH_STATUSES)[number]

/** Computed year on campus from admission year (e.g. admitted 2024 => 3 in 2026). */
export function computeYearOnCampus(
  admissionYear: number | null | undefined,
  nowYear: number = new Date().getFullYear(),
): number | null {
  if (admissionYear === null || admissionYear === undefined) return null
  const year = Number(admissionYear)
  if (!Number.isInteger(year) || year < 1900 || year > 2200) return null
  return Math.max(1, nowYear - year + 1)
}

/* ---------------- Candidate checklist (YDD WAEC/JAMB checklist) ---------------- */

export interface ChecklistGroup {
  key: string
  title: string
  items: Array<{ key: string; label: string }>
}

export const CANDIDATE_CHECKLIST: ChecklistGroup[] = [
  {
    key: 'documents',
    title: 'Document verification',
    items: [
      { key: 'doc.email', label: 'Valid email address (accessible always)' },
      { key: 'doc.phone', label: 'Dedicated phone number (not used by others)' },
      { key: 'doc.nin', label: 'NIN slip' },
      { key: 'doc.waec_slip', label: 'WAEC registration slip' },
      { key: 'doc.jamb_slip', label: 'JAMB registration slip' },
      { key: 'doc.birth', label: 'Birth certificate / Declaration of Age' },
      { key: 'doc.state_origin', label: 'State of Origin certificate' },
      { key: 'doc.olevel', label: "O' Level results (WAEC/NECO)" },
      { key: 'doc.lga', label: 'Local Government Identification' },
      { key: 'doc.passport', label: 'Passport photographs (extra copies)' },
    ],
  },
  {
    key: 'before',
    title: 'Before registration',
    items: [
      { key: 'before.nin_verified', label: 'NIN obtained and verified' },
      { key: 'before.waec_subjects', label: 'WAEC subjects selected (9 subjects total)' },
      {
        key: 'before.jamb_subjects',
        label: 'JAMB subject requirements checked for chosen course',
      },
      { key: 'before.email', label: 'Valid email address created' },
      { key: 'before.phone', label: 'Dedicated phone number / SIM ready' },
      { key: 'before.names_dob', label: 'Names and DOB consistent in all documents' },
      { key: 'before.passport', label: 'Passport photograph (white background)' },
      { key: 'before.field', label: 'Exam field known: Science, Commerce or Arts' },
      { key: 'before.iivc_clearance', label: 'Lagos State institutions: IIVC clearance' },
      { key: 'before.iivc_birth', label: 'IIVC: Birth certificate (original)' },
      {
        key: 'before.iivc_monarch',
        label: 'IIVC: Letter of identification from monarch (Oba/Baale)',
      },
      { key: 'before.iivc_parents', label: "IIVC: Parents' certificate" },
      { key: 'before.iivc_parent_id', label: "IIVC: Parents' identification documents" },
      { key: 'before.iivc_photos', label: 'IIVC: Two passport photographs' },
    ],
  },
  {
    key: 'waec',
    title: 'WAEC registration',
    items: [
      {
        key: 'waec.school_reg',
        label: 'School registration completed (school candidates)',
      },
      { key: 'waec.private_reg', label: 'Private registration started (if applicable)' },
      { key: 'waec.fees', label: 'Fees paid' },
      { key: 'waec.subjects', label: 'Subjects confirmed: English, Maths + 7 others' },
      { key: 'waec.trade', label: 'Trade subject selected' },
      { key: 'waec.verified', label: 'Registration details verified' },
    ],
  },
  {
    key: 'jamb',
    title: 'JAMB registration',
    items: [
      { key: 'jamb.sms', label: 'SMS sent: "NIN [your NIN]" to 55019/66019' },
      { key: 'jamb.profile_code', label: 'Profile code received' },
      { key: 'jamb.epin', label: 'e-PIN purchased from bank/NIPOST' },
      { key: 'jamb.cbt', label: 'CBT centre visited' },
      { key: 'jamb.biometrics', label: 'Biometrics captured (all 10 fingers)' },
      { key: 'jamb.photo', label: 'Photograph taken at the centre' },
      {
        key: 'jamb.institutions',
        label: '4 institutions selected (order of preference)',
      },
      { key: 'jamb.town', label: 'Exam town chosen' },
      { key: 'jamb.subjects', label: 'Subjects selected (Use of English + 3 others)' },
      { key: 'jamb.slip', label: 'Registration slip printed and verified' },
      { key: 'jamb.checked', label: 'Details checked for errors' },
    ],
  },
  {
    key: 'after',
    title: 'After registration',
    items: [
      { key: 'after.timetable', label: 'WAEC exam timetable checked' },
      { key: 'after.mock', label: 'JAMB mock exam attended (if registered)' },
      { key: 'after.exams', label: 'Main exams taken' },
      { key: 'after.upload', label: 'Results uploaded to the JAMB portal quickly' },
      { key: 'after.caps', label: 'JAMB CAPS monitored' },
      { key: 'after.admission_status', label: 'Admission status checked regularly' },
      {
        key: 'after.postutme_forms',
        label: 'Post-UTME forms tracked for chosen schools',
      },
      { key: 'after.postutme_taken', label: 'Post-UTME registered for and taken' },
      { key: 'after.cutoff', label: 'Cut-off marks researched for chosen course' },
      { key: 'after.fees', label: 'Acceptance, school fees and hostel paid on time' },
      {
        key: 'after.acceptance',
        label: 'Admission accepted on CAPS within the deadline',
      },
    ],
  },
]

export const CANDIDATE_CHECKLIST_KEYS: string[] = CANDIDATE_CHECKLIST.flatMap((group) =>
  group.items.map((item) => item.key),
)

/** Deep copy of the default checklist template (for a new editable year). */
export function defaultChecklistGroups(): ChecklistGroup[] {
  return JSON.parse(JSON.stringify(CANDIDATE_CHECKLIST)) as ChecklistGroup[]
}

export function checklistKeys(groups: ChecklistGroup[] = CANDIDATE_CHECKLIST): string[] {
  return groups.flatMap((group) => group.items.map((item) => item.key))
}

export function checklistProgress(
  raw: unknown,
  groups: ChecklistGroup[] = CANDIDATE_CHECKLIST,
): {
  done: number
  total: number
  percent: number
} {
  const keys = checklistKeys(groups)
  const total = keys.length
  const map =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  const done = keys.filter((key) => map[key] === true).length
  return {
    done,
    total,
    percent: total > 0 ? Math.round((done / total) * 100) : 0,
  }
}
