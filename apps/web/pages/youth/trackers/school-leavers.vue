<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import CandidateChecklistModal from '~/components/CandidateChecklistModal.vue'
import type { CandidateChecklistRow } from '~/types/youth-checklist'
import {
  COLLECTIONS,
  YOUTH_EXAM_BODY_LABELS,
  YOUTH_SUBJECTS,
  schoolLeaverGrade,
} from '@afc/shared'
import type { ExamResultRow } from '~/types/exam'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

const canCreateResult = computed(() => permissions.can(COLLECTIONS.examResults, 'create'))
const canUpdateResult = computed(() => permissions.can(COLLECTIONS.examResults, 'update'))

interface Programme {
  id: string
  name: string
  exam: string
  year?: number | null
  status: string
}
interface Facilitator {
  id: string
  person: string
  person_name?: string | null
  programme: string
  programme_name?: string | null
  subject?: string | null
  subjects?: string[] | null
  all_subjects?: boolean | null
  call_status: string
  status: string
}
interface CoachingStudent {
  id: string
  programme: string
  programme_name?: string | null
  person?: string | null
  person_name?: string | null
  campus_student?: string | null
  subjects: string[]
  status: string
}
interface Slot {
  id: string
  programme: string
  programme_name?: string | null
  subject: string
  facilitator?: string | null
  facilitator_name?: string | null
  day_of_week?: string | null
  start_time?: string | null
  end_time?: string | null
  location?: string | null
  status: string
}
interface ProgressRow {
  id: string
  campus_student?: string | null
  person?: string | null
  student_name?: string | null
  programme: string
  programme_name?: string | null
  assessment?: string | null
  score?: number | string | null
  max_score?: number | string | null
  progress_date?: string | null
  remarks?: string | null
}
interface AttendanceRow {
  id: string
  class_date: string
  timetable?: string | null
  programme?: string | null
  campus_student?: string | null
  person?: string | null
  present: boolean
}
interface CampusStudentLite {
  id: string
  person_name?: string | null
  course?: string | null
}
interface SchoolLeaverRow {
  id: string
  person: string
  person_name: string | null
  branch: string | null
  branch_name: string | null
  education_level: string | null
  post_secondary_status: string | null
  post_secondary_level: string | null
  candidate_status: string | null
  secondary_class: string | null
  school_status: string
  school_status_label: string
  institution: string | null
  course_of_study: string | null
  waec_subjects?: string[]
  utme_subjects?: string[]
  results: ExamResultRow[]
  result_count: number
  result_status: 'recorded' | 'missing'
  has_result: boolean
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-school-leavers',
  async () => {
    const safe = async <T,>(load: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await load()
      } catch {
        return fallback
      }
    }
    const [
      programmes,
      facilitators,
      timetable,
      progress,
      students,
      attendance,
      campusStudents,
      checklists,
      coachingStudents,
    ] = await Promise.all([
      safe(
        () =>
          api.get<{ data: Programme[] }>('/api/campus/programmes', {
            query: { limit: 200 },
          }),
        { data: [] as Programme[] },
      ),
      safe(
        () =>
          api.get<{ data: Facilitator[] }>('/api/campus/facilitators', {
            query: { limit: 200 },
          }),
        { data: [] as Facilitator[] },
      ),
      safe(
        () =>
          api.get<{ data: Slot[] }>('/api/campus/timetable', { query: { limit: 200 } }),
        { data: [] as Slot[] },
      ),
      safe(
        () =>
          api.get<{ data: ProgressRow[] }>('/api/campus/progress', {
            query: { limit: 200 },
          }),
        { data: [] as ProgressRow[] },
      ),
      api.get<{ data: SchoolLeaverRow[] }>('/api/youth/trackers/school-leavers'),
      safe(
        () =>
          api.get<{ data: AttendanceRow[] }>('/api/campus/attendance', {
            query: { limit: 200 },
          }),
        { data: [] as AttendanceRow[] },
      ),
      safe(
        () =>
          api.get<{ data: CampusStudentLite[] }>('/api/campus/students', {
            query: { limit: 200 },
          }),
        { data: [] as CampusStudentLite[] },
      ),
      safe(
        () =>
          api.get<{ data: CandidateChecklistRow[] }>('/api/youth/trackers/checklists'),
        { data: [] as CandidateChecklistRow[] },
      ),
      safe(
        () =>
          api.get<{ data: CoachingStudent[] }>('/api/campus/coaching-students', {
            query: { limit: 500 },
          }),
        { data: [] as CoachingStudent[] },
      ),
    ])
    return {
      programmes: programmes.data ?? [],
      facilitators: facilitators.data ?? [],
      timetable: timetable.data ?? [],
      progress: progress.data ?? [],
      students: students.data ?? [],
      attendance: attendance.data ?? [],
      campusStudents: campusStudents.data ?? [],
      checklists: checklists.data ?? [],
      coachingStudents: coachingStudents.data ?? [],
    }
  },
)

const programmes = computed<Programme[]>(() => data.value?.programmes ?? [])
const facilitators = computed<Facilitator[]>(() => data.value?.facilitators ?? [])
const timetable = computed<Slot[]>(() => data.value?.timetable ?? [])
const progress = computed<ProgressRow[]>(() => data.value?.progress ?? [])
const students = computed<SchoolLeaverRow[]>(() => data.value?.students ?? [])
const checklistRows = computed<CandidateChecklistRow[]>(
  () => data.value?.checklists ?? [],
)
const checklistByPerson = computed(
  () =>
    new Map(
      checklistRows.value.map((r: CandidateChecklistRow) => [String(r.person ?? ''), r]),
    ),
)
function checklistFor(row: SchoolLeaverRow): CandidateChecklistRow | undefined {
  return checklistByPerson.value.get(String(row.person ?? ''))
}
const checklistOpen = ref(false)
const checklistRow = ref<CandidateChecklistRow | null>(null)
function openChecklist(row: SchoolLeaverRow): void {
  const found = checklistFor(row)
  if (!found) return
  checklistRow.value = found
  checklistOpen.value = true
}
function onChecklistUpdated(payload: {
  id: string
  checklist: Record<string, boolean>
  checklist_year?: number
  progress: CandidateChecklistRow['progress']
}): void {
  if (data.value?.checklists) {
    data.value.checklists = data.value.checklists.map((r: CandidateChecklistRow) =>
      r.id === payload.id
        ? {
            ...r,
            checklist: payload.checklist,
            checklist_year: payload.checklist_year ?? r.checklist_year,
            progress: payload.progress,
          }
        : r,
    )
  }
  if (checklistRow.value?.id === payload.id) {
    checklistRow.value = {
      ...checklistRow.value,
      checklist: payload.checklist,
      checklist_year: payload.checklist_year ?? checklistRow.value.checklist_year,
      progress: payload.progress,
    }
  }
}
const coachingStudents = computed<CoachingStudent[]>(
  () => data.value?.coachingStudents ?? [],
)
const attendance = computed<AttendanceRow[]>(() => data.value?.attendance ?? [])
const campusStudents = computed<CampusStudentLite[]>(
  () => data.value?.campusStudents ?? [],
)

const programmeFilter = ref('all')
const studentSearch = ref('')
const attendanceSearch = ref('')
const programmeFilterOptions = computed(() => [
  { label: 'All programmes', value: 'all' },
  ...programmes.value.map((p: Programme) => ({ label: p.name, value: p.id })),
])
const programmeOptions = computed(() =>
  programmes.value.map((p: Programme) => ({ label: p.name, value: p.id })),
)
const resultSubjects = (row: SchoolLeaverRow): string[] => {
  const fromResults = row.results.flatMap((result) =>
    (result.breakdown?.subjects ?? []).map((subject) => subject.subject),
  )
  return [
    ...new Set([
      ...fromResults,
      ...(row.waec_subjects ?? []),
      ...(row.utme_subjects ?? []),
    ]),
  ]
}
const filteredStudents = computed(() => {
  const q = studentSearch.value.trim().toLowerCase()
  return students.value.filter((row: SchoolLeaverRow) => {
    if (!q) return true
    const hay =
      `${row.person_name ?? ''} ${row.branch_name ?? ''} ${row.school_status_label} ${row.institution ?? ''} ${row.course_of_study ?? ''} ${resultSubjects(row).join(' ')}`.toLowerCase()
    return hay.includes(q)
  })
})
const candidateColumns: TableColumnDef<SchoolLeaverRow>[] = [
  { key: 'candidate', label: 'Candidate', value: (r) => r.person_name ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'status', label: 'School status', value: (r) => r.school_status_label },
  {
    key: 'result',
    label: 'Result status',
    value: (r) =>
      r.results
        .map((result) => `${result.exam} ${result.exam_year ?? ''} ${result.status}`)
        .join('; '),
  },
  { key: 'subjects', label: 'Subjects', value: (r) => resultSubjects(r).join('; ') },
  {
    key: 'checklist',
    label: 'Checklist',
    value: (r) => `${checklistFor(r)?.progress.percent ?? 0}%`,
  },
]
const { visibleKeys: candidateVisibleKeys, isVisible: candidateVisible } =
  useColumnVisibility('youth-school-leavers-candidates', candidateColumns)
const missingResultCount = computed(
  () => students.value.filter((row: SchoolLeaverRow) => !row.has_result).length,
)
const filteredFacilitators = computed(() =>
  programmeFilter.value === 'all'
    ? facilitators.value
    : facilitators.value.filter(
        (r: Facilitator) => r.programme === programmeFilter.value,
      ),
)
const filteredTimetable = computed(() => {
  const q = timetableSearch.value.trim().toLowerCase()
  return timetable.value.filter((r: Slot) => {
    if (programmeFilter.value !== 'all' && r.programme !== programmeFilter.value)
      return false
    if (!q) return true
    const hay =
      `${r.programme_name ?? ''} ${r.subject} ${r.day_of_week ?? ''} ${r.facilitator_name ?? ''} ${r.location ?? ''}`.toLowerCase()
    return hay.includes(q)
  })
})
function facilitatorSubjects(row: Facilitator): string[] {
  if (Array.isArray(row.subjects) && row.subjects.length > 0) return row.subjects
  return row.subject ? [row.subject] : []
}
function facilitatorSubjectLabel(row: Facilitator): string {
  if (row.all_subjects) return 'All subjects'
  const subjects = facilitatorSubjects(row)
  return subjects.length > 0 ? subjects.join(', ') : '—'
}
function subjectKey(value: string): string {
  return value.trim().toLowerCase()
}
function facilitatorCoversSubject(
  row: Facilitator,
  programmeId: string,
  subject: string,
): boolean {
  if (row.programme !== programmeId || row.status === 'inactive') return false
  if (row.all_subjects) return true
  return facilitatorSubjects(row).some(
    (entry) => subjectKey(entry) === subjectKey(subject),
  )
}
function studentSubjectRows(row: CoachingStudent): string[] {
  return Array.isArray(row.subjects) ? row.subjects.filter(Boolean) : []
}
function missingStudentSubjects(row: CoachingStudent): string[] {
  return studentSubjectRows(row).filter(
    (subject) =>
      !facilitators.value.some((facilitator: Facilitator) =>
        facilitatorCoversSubject(facilitator, row.programme, subject),
      ),
  )
}
function fullCoverFacilitators(row: CoachingStudent): string[] {
  const subjects = studentSubjectRows(row)
  if (subjects.length === 0) return []
  return facilitators.value
    .filter(
      (facilitator: Facilitator) =>
        facilitator.programme === row.programme &&
        facilitator.status !== 'inactive' &&
        subjects.every((subject) =>
          facilitatorCoversSubject(facilitator, row.programme, subject),
        ),
    )
    .map((facilitator: Facilitator) => facilitator.person_name ?? 'Unnamed facilitator')
}
const studentSubjectSearch = ref('')
const filteredCoachingStudents = computed(() => {
  const q = studentSubjectSearch.value.trim().toLowerCase()
  return coachingStudents.value.filter((row: CoachingStudent) => {
    if (programmeFilter.value !== 'all' && row.programme !== programmeFilter.value)
      return false
    if (!q) return true
    const hay =
      `${row.person_name ?? ''} ${row.programme_name ?? ''} ${studentSubjectRows(row).join(' ')}`.toLowerCase()
    return hay.includes(q)
  })
})
const coverageColumns: TableColumnDef<CoachingStudent>[] = [
  { key: 'student', label: 'Student', value: (r) => r.person_name ?? '' },
  { key: 'programme', label: 'Programme', value: (r) => r.programme_name ?? '' },
  { key: 'subjects', label: 'Subjects', value: (r) => studentSubjectRows(r).join('; ') },
  {
    key: 'all_covered',
    label: 'Facilitators covering all subjects',
    value: (r) => fullCoverFacilitators(r).join('; '),
  },
  {
    key: 'missing',
    label: 'Missing subject coverage',
    value: (r) => missingStudentSubjects(r).join('; '),
  },
]
const { visibleKeys: coverageVisibleKeys, isVisible: coverageVisible } =
  useColumnVisibility('youth-school-leavers-coverage', coverageColumns)
const facilitatorColumns: TableColumnDef<Facilitator>[] = [
  { key: 'person', label: 'Facilitator', value: (r) => r.person_name ?? '' },
  { key: 'programme', label: 'Programme', value: (r) => r.programme_name ?? '' },
  { key: 'subject', label: 'Subject(s)', value: (r) => facilitatorSubjectLabel(r) },
  {
    key: 'call_status',
    label: 'Call status',
    value: (r) => r.call_status.replace(/_/g, ' '),
  },
]
const { visibleKeys: facilitatorVisibleKeys, isVisible: facilitatorVisible } =
  useColumnVisibility('youth-school-leavers-facilitators', facilitatorColumns)
const timetableSearch = ref('')
const timetableColumns: TableColumnDef<Slot>[] = [
  { key: 'programme', label: 'Programme', value: (r) => r.programme_name ?? '' },
  { key: 'subject', label: 'Subject', value: (r) => r.subject },
  { key: 'day', label: 'Day', value: (r) => r.day_of_week ?? '' },
  {
    key: 'time',
    label: 'Time',
    value: (r) => `${formatTime(r.start_time)} - ${formatTime(r.end_time)}`,
  },
  { key: 'facilitator', label: 'Facilitator', value: (r) => r.facilitator_name ?? '' },
  { key: 'location', label: 'Location', value: (r) => r.location ?? '' },
]
const { visibleKeys: timetableVisibleKeys, isVisible: timetableVisible } =
  useColumnVisibility('youth-school-leavers-timetable', timetableColumns)
const attendanceColumns: TableColumnDef<AttendanceRow>[] = [
  { key: 'date', label: 'Date', value: (r) => r.class_date },
  { key: 'student', label: 'Student', value: (r) => attendanceStudentName(r) },
  {
    key: 'programme',
    label: 'Programme',
    value: (r) =>
      programmes.value.find((p: Programme) => p.id === r.programme)?.name ??
      r.programme ??
      '',
  },
  { key: 'present', label: 'Present', value: (r) => (r.present ? 'Present' : 'Absent') },
]
const { visibleKeys: attendanceVisibleKeys, isVisible: attendanceVisible } =
  useColumnVisibility('youth-school-leavers-attendance', attendanceColumns)
const progressSearch = ref('')
const progressColumns: TableColumnDef<ProgressRow>[] = [
  { key: 'student', label: 'Student', value: (r) => r.student_name ?? '' },
  { key: 'programme', label: 'Programme', value: (r) => r.programme_name ?? '' },
  { key: 'subject', label: 'Subject', value: (r) => r.assessment ?? '' },
  { key: 'score', label: 'Score', value: (r) => r.score ?? '' },
  { key: 'grade', label: 'Grade', value: (r) => progressGrade(r) },
  { key: 'date', label: 'Date', value: (r) => r.progress_date ?? '' },
  { key: 'remarks', label: 'Remarks', value: (r) => r.remarks ?? '' },
]
const { visibleKeys: progressVisibleKeys, isVisible: progressVisible } =
  useColumnVisibility('youth-school-leavers-progress', progressColumns)
const filteredProgress = computed(() => {
  const q = progressSearch.value.trim().toLowerCase()
  return progress.value.filter((r: ProgressRow) => {
    if (programmeFilter.value !== 'all' && r.programme !== programmeFilter.value)
      return false
    if (!q) return true
    const hay =
      `${r.student_name ?? ''} ${r.programme_name ?? ''} ${r.assessment ?? ''} ${r.remarks ?? ''}`.toLowerCase()
    return hay.includes(q)
  })
})
const campusStudentById = computed(
  () => new Map(campusStudents.value.map((row: CampusStudentLite) => [row.id, row])),
)
function attendanceStudentName(row: AttendanceRow): string {
  if (row.campus_student) {
    const hit = campusStudentById.value.get(row.campus_student)
    if (hit?.person_name) return hit.person_name
  }
  if (row.person) {
    const hit = students.value.find((s: SchoolLeaverRow) => s.person === row.person)
    if (hit?.person_name) return hit.person_name
  }
  return row.campus_student ? `Student ${row.campus_student.slice(0, 8)}` : '—'
}
const filteredAttendance = computed(() => {
  const q = attendanceSearch.value.trim().toLowerCase()
  return attendance.value.filter((row: AttendanceRow) => {
    if (programmeFilter.value !== 'all' && row.programme !== programmeFilter.value)
      return false
    if (!q) return true
    const programme =
      programmes.value.find((p: Programme) => p.id === row.programme)?.name ?? ''
    return `${row.class_date} ${attendanceStudentName(row)} ${programme}`
      .toLowerCase()
      .includes(q)
  })
})

function formatTime(value?: string | null): string {
  return value ? String(value).slice(0, 5) : '—'
}
function progressGrade(row: ProgressRow): string {
  return schoolLeaverGrade(
    row.score == null ? null : Number(row.score),
    row.max_score == null ? null : Number(row.max_score),
  )
}
function programmeExamLabel(p: Programme): string {
  const examLabel =
    p.exam === 'both' ? 'WAEC & UTME' : (YOUTH_EXAM_BODY_LABELS[p.exam] ?? p.exam)
  return `${examLabel}${p.year ? ` · ${p.year}` : ''}`
}
function examResultLabel(result: ExamResultRow): string {
  const exam =
    result.exam === 'utme'
      ? 'UTME'
      : (YOUTH_EXAM_BODY_LABELS[result.exam_body ?? 'waec'] ??
        result.exam_body ??
        'O’Level')
  return `${exam}${result.exam_year ? ` · ${result.exam_year}` : ''} · ${result.status}`
}

const notice = ref('')
const actionError = ref('')

/* ---------------- result modal (WAEC/UTME, prefilled candidate) ---------------- */
const resultModalOpen = ref(false)
const resultEditing = ref<ExamResultRow | null>(null)
const resultLockedPerson = ref<{ id: string; name?: string | null } | null>(null)

function openRecordResult(row: SchoolLeaverRow): void {
  resultEditing.value = null
  resultLockedPerson.value = { id: row.person, name: row.person_name }
  resultModalOpen.value = true
}

function openEditResult(result: ExamResultRow): void {
  resultEditing.value = result
  resultLockedPerson.value = null
  resultModalOpen.value = true
}

/* ---------------- create programme ---------------- */
const showProgramme = ref(false)
const programmeSaving = ref(false)
const programmeForm = ref({
  name: '',
  exam: 'waec',
  year: String(new Date().getFullYear()),
})
async function saveProgramme(): Promise<void> {
  actionError.value = ''
  if (!programmeForm.value.name.trim()) {
    actionError.value = 'Programme name is required.'
    return
  }
  programmeSaving.value = true
  try {
    await api.post('/api/campus/programmes', {
      name: programmeForm.value.name.trim(),
      exam: programmeForm.value.exam,
      year: programmeForm.value.year ? Number(programmeForm.value.year) : null,
    })
    showProgramme.value = false
    programmeForm.value = {
      name: '',
      exam: 'waec',
      year: String(new Date().getFullYear()),
    }
    notice.value = 'Coaching programme added.'
    await refresh()
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not save programme'
  } finally {
    programmeSaving.value = false
  }
}

/* ---------------- add facilitator ---------------- */
const subjectOptions = YOUTH_SUBJECTS.map((subject: string) => ({
  label: subject,
  value: subject,
}))
const requiredSubjectOptions = computed(() => [
  { label: 'Select subject…', value: '__none__' },
  ...subjectOptions,
])

const showFacilitator = ref(false)
const facilitatorSaving = ref(false)
const editingFacilitatorId = ref<string | null>(null)
const facilitatorForm = ref({
  person: '',
  programme: '',
  subjects: [] as string[],
  all_subjects: false,
  call_status: 'registered',
})
const facilitatorSubjectItems = computed(() => subjectOptions)
function openCreateFacilitator(): void {
  editingFacilitatorId.value = null
  facilitatorForm.value = {
    person: '',
    programme: '',
    subjects: [],
    all_subjects: false,
    call_status: 'registered',
  }
  actionError.value = ''
  showFacilitator.value = true
}
function openEditFacilitator(row: Facilitator): void {
  editingFacilitatorId.value = row.id
  facilitatorForm.value = {
    person: row.person,
    programme: row.programme,
    subjects: facilitatorSubjects(row),
    all_subjects: row.all_subjects === true,
    call_status: row.call_status,
  }
  actionError.value = ''
  showFacilitator.value = true
}
async function saveFacilitator(): Promise<void> {
  actionError.value = ''
  if (!facilitatorForm.value.person || !facilitatorForm.value.programme) {
    actionError.value = 'Choose a person and a programme.'
    return
  }
  facilitatorSaving.value = true
  try {
    const subjects = facilitatorForm.value.all_subjects
      ? []
      : facilitatorForm.value.subjects.map((s: string) => s.trim()).filter(Boolean)
    if (editingFacilitatorId.value) {
      await api.patch(`/api/campus/facilitators/${editingFacilitatorId.value}`, {
        subjects,
        all_subjects: facilitatorForm.value.all_subjects,
        call_status: facilitatorForm.value.call_status,
      })
      notice.value = 'Facilitator updated.'
    } else {
      await api.post('/api/campus/facilitators', {
        person: facilitatorForm.value.person,
        programme: facilitatorForm.value.programme,
        subject: subjects[0] ?? null,
        subjects,
        all_subjects: facilitatorForm.value.all_subjects,
        call_status: facilitatorForm.value.call_status,
      })
      notice.value = 'Facilitator added.'
    }
    showFacilitator.value = false
    facilitatorForm.value = {
      person: '',
      programme: '',
      subjects: [],
      all_subjects: false,
      call_status: 'registered',
    }
    await refresh()
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not save facilitator'
  } finally {
    facilitatorSaving.value = false
  }
}
const editingStudent = ref<CoachingStudent | null>(null)
const showStudentSubjects = ref(false)
const studentSubjectForm = ref<string[]>([])
const studentSubjectSaving = ref(false)
function openStudentSubjects(row: CoachingStudent): void {
  editingStudent.value = row
  studentSubjectForm.value = studentSubjectRows(row)
  showStudentSubjects.value = true
}
async function saveStudentSubjects(): Promise<void> {
  if (!editingStudent.value) return
  studentSubjectSaving.value = true
  actionError.value = ''
  try {
    await api.patch(`/api/campus/coaching-students/${editingStudent.value.id}`, {
      subjects: studentSubjectForm.value.map((s: string) => s.trim()).filter(Boolean),
    })
    showStudentSubjects.value = false
    notice.value = 'Student subjects updated.'
    await refresh()
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not update student subjects'
  } finally {
    studentSubjectSaving.value = false
  }
}

/* ---------------- add timetable slot ---------------- */
const showSlot = ref(false)
const slotSaving = ref(false)
const slotForm = ref({
  programme: '',
  subject: '__none__',
  facilitator: '',
  day_of_week: 'saturday',
  start_time: '',
  end_time: '',
  location: '',
})
async function saveSlot(): Promise<void> {
  actionError.value = ''
  if (!slotForm.value.programme || slotForm.value.subject === '__none__') {
    actionError.value = 'Choose a programme and a subject from the list.'
    return
  }
  slotSaving.value = true
  try {
    await api.post('/api/campus/timetable', {
      programme: slotForm.value.programme,
      subject: slotForm.value.subject,
      facilitator: slotForm.value.facilitator || null,
      day_of_week: slotForm.value.day_of_week,
      start_time: slotForm.value.start_time || null,
      end_time: slotForm.value.end_time || null,
      location: slotForm.value.location.trim() || null,
    })
    showSlot.value = false
    slotForm.value = {
      programme: '',
      subject: '__none__',
      facilitator: '',
      day_of_week: 'saturday',
      start_time: '',
      end_time: '',
      location: '',
    }
    notice.value = 'Timetable slot added.'
    await refresh()
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Could not add slot'
  } finally {
    slotSaving.value = false
  }
}

const dayOptions = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
].map((value) => ({ label: value.charAt(0).toUpperCase() + value.slice(1), value }))
const examOptions = [
  { label: 'WAEC / O’Level only', value: 'waec' },
  { label: 'UTME only', value: 'utme' },
  { label: 'WAEC & UTME (both)', value: 'both' },
  { label: 'Other', value: 'other' },
]
</script>

<template>
  <div>
    <PageHeader
      title="School Leavers"
      description="School-leaver candidates from the church database (post-secondary awaiting result / processing admission), their WAEC/UTME result status, plus coaching programmes, facilitators, timetable and assessments."
    >
      <template #actions>
        <UButton
          size="sm"
          icon="i-lucide-plus"
          label="Programme"
          @click="showProgramme = true"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-user-plus"
          label="Facilitator"
          @click="openCreateFacilitator"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-calendar-plus"
          label="Timetable slot"
          @click="showSlot = true"
        />
      </template>
    </PageHeader>
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/school-leavers" />

    <UAlert
      v-if="error"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Could not load School Leavers data"
      :description="error.message"
    />
    <UAlert v-if="notice" class="mb-3" color="success" variant="subtle" :title="notice" />
    <UAlert
      v-if="actionError"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Could not save"
      :description="actionError"
    />

    <UCard class="mb-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-semibold">
            School-leaver candidates ({{ students.length }})
          </h2>
          <div class="flex flex-wrap items-center gap-2">
            <UBadge v-if="missingResultCount > 0" color="warning" variant="subtle">
              {{ missingResultCount }} result{{ missingResultCount === 1 ? '' : 's' }}
              missing
            </UBadge>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              to="/youth/trackers/exams"
              icon="i-lucide-award"
              label="Open exams tracker"
            />
          </div>
        </div>
      </template>
      <p class="mb-3 text-xs text-gray-500 dark:text-gray-400">
        Source: church People profiles with Education level = Post Secondary or
        post-secondary status Awaiting result / Processing admission (plus completed
        secondary youth profiles). This is a filtered school-leaver list, not the entire
        church directory. Each row shows whether a WAEC/UTME result exists; Record result
        opens the exam form already tied to that candidate.
      </p>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <UInput
          v-model="studentSearch"
          icon="i-lucide-search"
          placeholder="Search school leaver, branch, status, school, subject…"
          aria-label="Search school-leaver candidates"
          class="max-w-md flex-1"
        />
        <ColumnVisibilityMenu
          v-model="candidateVisibleKeys"
          :columns="candidateColumns"
        />
      </div>
      <div v-if="pending" class="flex justify-center py-6">
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-gray-400" />
      </div>
      <p v-else-if="filteredStudents.length === 0" class="py-3 text-sm text-gray-500">
        No school-leaver candidates match. Candidates appear from People profiles where
        Education level is Post Secondary, or from youth profiles with a secondary
        candidate status / completed secondary class.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="candidateVisible('candidate')" class="px-2 py-1.5 font-medium">
                Candidate
              </th>
              <th v-if="candidateVisible('branch')" class="px-2 py-1.5 font-medium">
                Branch
              </th>
              <th v-if="candidateVisible('status')" class="px-2 py-1.5 font-medium">
                School status
              </th>
              <th v-if="candidateVisible('result')" class="px-2 py-1.5 font-medium">
                Result status
              </th>
              <th v-if="candidateVisible('subjects')" class="px-2 py-1.5 font-medium">
                Subjects
              </th>
              <th v-if="candidateVisible('checklist')" class="px-2 py-1.5 font-medium">
                Checklist
              </th>
              <th class="px-2 py-1.5 font-medium">Action</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, i) in filteredStudents"
              :key="r.person"
              :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td v-if="candidateVisible('candidate')" class="px-2 py-2 font-medium">
                <NuxtLink
                  :to="`/people/${r.person}`"
                  class="text-gray-900 hover:text-primary-600 dark:text-white"
                >
                  {{ r.person_name ?? 'Unnamed' }}
                </NuxtLink>
                <p
                  v-if="r.institution || r.course_of_study"
                  class="text-xs text-gray-500"
                >
                  {{ [r.institution, r.course_of_study].filter(Boolean).join(' · ') }}
                </p>
              </td>
              <td
                v-if="candidateVisible('branch')"
                class="px-2 py-2 text-gray-600 dark:text-gray-300"
              >
                {{ r.branch_name ?? '—' }}
              </td>
              <td v-if="candidateVisible('status')" class="px-2 py-2">
                <UBadge color="neutral" variant="subtle">
                  {{ r.school_status_label }}
                </UBadge>
              </td>
              <td v-if="candidateVisible('result')" class="px-2 py-2">
                <div class="flex flex-wrap items-center gap-1">
                  <UBadge :color="r.has_result ? 'success' : 'warning'" variant="subtle">
                    {{ r.has_result ? 'Result recorded' : 'Result missing' }}
                  </UBadge>
                  <UBadge
                    v-for="result in r.results"
                    :key="result.id"
                    color="info"
                    variant="subtle"
                  >
                    {{ examResultLabel(result) }}
                  </UBadge>
                </div>
              </td>
              <td
                v-if="candidateVisible('subjects')"
                class="max-w-xs px-2 py-2 text-xs text-gray-600 dark:text-gray-300"
              >
                {{ resultSubjects(r).join(', ') || '—' }}
              </td>
              <td v-if="candidateVisible('checklist')" class="px-2 py-2">
                <UButton
                  v-if="checklistFor(r)"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-list-checks"
                  :label="`${checklistFor(r)!.progress.percent}%`"
                  :title="`${checklistFor(r)!.progress.done}/${checklistFor(r)!.progress.total} checklist items`"
                  @click="openChecklist(r)"
                />
                <span v-else class="text-xs text-gray-400">No profile</span>
              </td>
              <td class="px-2 py-2">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    v-if="!r.has_result && canCreateResult"
                    size="xs"
                    color="primary"
                    variant="soft"
                    icon="i-lucide-clipboard-plus"
                    label="Record result"
                    @click="openRecordResult(r)"
                  />
                  <UButton
                    v-else-if="r.has_result && canUpdateResult"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-pencil"
                    label="Edit result"
                    @click="openEditResult(r.results[0]!)"
                  />
                  <span v-else class="text-xs text-gray-400">View only</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <USelect
        v-model="programmeFilter"
        :items="programmeFilterOptions"
        class="w-64"
        aria-label="Filter by coaching programme"
      />
      <div class="flex flex-wrap gap-2">
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          to="/campus/timetable"
          icon="i-lucide-calendar-days"
          label="Full timetable & facilitators page"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          to="/campus/progress"
          icon="i-lucide-chart-line"
          label="Progress & reports"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          to="/campus/attendance"
          icon="i-lucide-clipboard-check"
          label="Class attendance"
        />
      </div>
    </div>

    <div v-if="pending" class="flex justify-center py-12">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <div v-else class="grid gap-4 lg:grid-cols-2">
      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Coaching programmes</h2>
            <span class="text-xs text-gray-500">{{ programmes.length }}</span>
          </div>
        </template>
        <p v-if="programmes.length === 0" class="text-sm text-gray-500">
          No coaching programmes yet. This list comes from the campus coaching_programmes
          register (not the general church list) — add one with the Programme button.
        </p>
        <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
          <li
            v-for="p in programmes"
            :key="p.id"
            class="flex items-center justify-between gap-2 py-2"
          >
            <span class="font-medium">{{ p.name }}</span>
            <span class="text-xs text-gray-500">
              {{ programmeExamLabel(p) }} · {{ p.status }}
            </span>
          </li>
        </ul>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">
              Facilitators ({{ filteredFacilitators.length }})
            </h2>
            <ColumnVisibilityMenu
              v-model="facilitatorVisibleKeys"
              :columns="facilitatorColumns"
            />
          </div>
        </template>
        <p v-if="filteredFacilitators.length === 0" class="text-sm text-gray-500">
          No facilitators registered for this programme yet. Choose a person from the
          church database and link them to a coaching programme.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th v-if="facilitatorVisible('person')" class="px-2 py-1.5 font-medium">
                  Facilitator
                </th>
                <th
                  v-if="facilitatorVisible('programme')"
                  class="px-2 py-1.5 font-medium"
                >
                  Programme
                </th>
                <th v-if="facilitatorVisible('subject')" class="px-2 py-1.5 font-medium">
                  Subject(s)
                </th>
                <th
                  v-if="facilitatorVisible('call_status')"
                  class="px-2 py-1.5 font-medium"
                >
                  Call status
                </th>
                <th class="px-2 py-1.5 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(r, i) in filteredFacilitators"
                :key="r.id"
                :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td v-if="facilitatorVisible('person')" class="px-2 py-2">
                  {{ r.person_name ?? '—' }}
                </td>
                <td v-if="facilitatorVisible('programme')" class="px-2 py-2">
                  {{ r.programme_name ?? '—' }}
                </td>
                <td v-if="facilitatorVisible('subject')" class="px-2 py-2 text-xs">
                  {{ facilitatorSubjectLabel(r) }}
                </td>
                <td v-if="facilitatorVisible('call_status')" class="px-2 py-2 capitalize">
                  {{ r.call_status.replace(/_/g, ' ') }}
                </td>
                <td class="px-2 py-2">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEditFacilitator(r)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard class="lg:col-span-2">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">
              Coaching timetable ({{ filteredTimetable.length }})
            </h2>
            <div class="flex flex-wrap items-center gap-2">
              <UInput
                v-model="timetableSearch"
                size="sm"
                icon="i-lucide-search"
                placeholder="Filter timetable…"
                aria-label="Filter timetable"
                class="w-48"
              />
              <ColumnVisibilityMenu
                v-model="timetableVisibleKeys"
                :columns="timetableColumns"
              />
            </div>
          </div>
        </template>
        <p v-if="filteredTimetable.length === 0" class="text-sm text-gray-500">
          No timetable slots yet.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th v-if="timetableVisible('programme')" class="px-2 py-1.5 font-medium">
                  Programme
                </th>
                <th v-if="timetableVisible('subject')" class="px-2 py-1.5 font-medium">
                  Subject
                </th>
                <th v-if="timetableVisible('day')" class="px-2 py-1.5 font-medium">
                  Day
                </th>
                <th v-if="timetableVisible('time')" class="px-2 py-1.5 font-medium">
                  Time
                </th>
                <th
                  v-if="timetableVisible('facilitator')"
                  class="px-2 py-1.5 font-medium"
                >
                  Facilitator
                </th>
                <th v-if="timetableVisible('location')" class="px-2 py-1.5 font-medium">
                  Location
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(r, i) in filteredTimetable"
                :key="r.id"
                :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td v-if="timetableVisible('programme')" class="px-2 py-2">
                  {{ r.programme_name ?? '—' }}
                </td>
                <td v-if="timetableVisible('subject')" class="px-2 py-2 font-medium">
                  {{ r.subject }}
                </td>
                <td v-if="timetableVisible('day')" class="px-2 py-2 capitalize">
                  {{ r.day_of_week ?? '—' }}
                </td>
                <td v-if="timetableVisible('time')" class="px-2 py-2 tabular-nums">
                  {{ formatTime(r.start_time) }} – {{ formatTime(r.end_time) }}
                </td>
                <td v-if="timetableVisible('facilitator')" class="px-2 py-2">
                  {{ r.facilitator_name ?? '—' }}
                </td>
                <td v-if="timetableVisible('location')" class="px-2 py-2">
                  {{ r.location ?? '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard class="lg:col-span-2">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">
                Student subjects & facilitator coverage ({{
                  filteredCoachingStudents.length
                }})
              </h2>
              <p class="text-xs text-gray-500">
                Students are auto-enrolled in the matching active WAEC/UTME programme when
                a result is recorded; subjects are collected from the result entry and can
                be edited here.
              </p>
            </div>
            <ColumnVisibilityMenu
              v-model="coverageVisibleKeys"
              :columns="coverageColumns"
            />
          </div>
        </template>
        <UInput
          v-model="studentSubjectSearch"
          icon="i-lucide-search"
          placeholder="Filter by student, programme or subject…"
          aria-label="Filter student subjects"
          class="mb-3 max-w-md"
        />
        <p v-if="filteredCoachingStudents.length === 0" class="text-sm text-gray-500">
          No coaching student subject records for this programme yet. Record a WAEC/UTME
          result on a candidate row above and they will be enrolled automatically.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th v-if="coverageVisible('student')" class="px-2 py-1.5 font-medium">
                  Student
                </th>
                <th v-if="coverageVisible('programme')" class="px-2 py-1.5 font-medium">
                  Programme
                </th>
                <th v-if="coverageVisible('subjects')" class="px-2 py-1.5 font-medium">
                  Subjects
                </th>
                <th v-if="coverageVisible('all_covered')" class="px-2 py-1.5 font-medium">
                  Facilitators covering all
                </th>
                <th v-if="coverageVisible('missing')" class="px-2 py-1.5 font-medium">
                  Missing coverage
                </th>
                <th class="px-2 py-1.5 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(row, i) in filteredCoachingStudents"
                :key="row.id"
                :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td v-if="coverageVisible('student')" class="px-2 py-2 font-medium">
                  {{ row.person_name ?? '—' }}
                </td>
                <td v-if="coverageVisible('programme')" class="px-2 py-2">
                  {{ row.programme_name ?? '—' }}
                </td>
                <td v-if="coverageVisible('subjects')" class="px-2 py-2 text-xs">
                  <div class="flex flex-wrap gap-1">
                    <UBadge
                      v-for="subject in studentSubjectRows(row)"
                      :key="`${row.id}-${subject}`"
                      color="neutral"
                      variant="subtle"
                      size="xs"
                    >
                      {{ subject }}
                    </UBadge>
                    <span
                      v-if="studentSubjectRows(row).length === 0"
                      class="text-gray-400"
                      >—</span
                    >
                  </div>
                </td>
                <td v-if="coverageVisible('all_covered')" class="px-2 py-2 text-xs">
                  <template v-if="fullCoverFacilitators(row).length > 0">
                    <UBadge color="success" variant="subtle" size="xs">
                      {{ fullCoverFacilitators(row).join(', ') }}
                    </UBadge>
                  </template>
                  <span v-else class="text-gray-400">None yet</span>
                </td>
                <td v-if="coverageVisible('missing')" class="px-2 py-2 text-xs">
                  <div class="flex flex-wrap gap-1">
                    <UBadge
                      v-for="subject in missingStudentSubjects(row)"
                      :key="`${row.id}-miss-${subject}`"
                      color="warning"
                      variant="subtle"
                      size="xs"
                    >
                      {{ subject }}
                    </UBadge>
                    <span
                      v-if="missingStudentSubjects(row).length === 0"
                      class="text-emerald-600"
                    >
                      All covered
                    </span>
                  </div>
                </td>
                <td class="px-2 py-2">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-pencil"
                    label="Subjects"
                    @click="openStudentSubjects(row)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard class="lg:col-span-2">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">
              Coaching class attendance ({{ filteredAttendance.length }})
            </h2>
            <div class="flex flex-wrap items-center gap-2">
              <ColumnVisibilityMenu
                v-model="attendanceVisibleKeys"
                :columns="attendanceColumns"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                to="/campus/attendance"
                icon="i-lucide-clipboard-check"
                label="Mark coaching attendance"
              />
            </div>
          </div>
        </template>
        <UInput
          v-model="attendanceSearch"
          icon="i-lucide-search"
          placeholder="Filter attendance by student, programme or date…"
          aria-label="Filter coaching attendance"
          class="mb-3 max-w-md"
        />
        <p v-if="filteredAttendance.length === 0" class="text-sm text-gray-500">
          No coaching class attendance matches. Mark attendance on the campus coaching
          attendance page.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th v-if="attendanceVisible('date')" class="px-2 py-1.5 font-medium">
                  Date
                </th>
                <th v-if="attendanceVisible('student')" class="px-2 py-1.5 font-medium">
                  Student
                </th>
                <th v-if="attendanceVisible('programme')" class="px-2 py-1.5 font-medium">
                  Programme
                </th>
                <th v-if="attendanceVisible('present')" class="px-2 py-1.5 font-medium">
                  Present
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(r, i) in filteredAttendance"
                :key="r.id"
                :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td v-if="attendanceVisible('date')" class="px-2 py-2">
                  {{ r.class_date }}
                </td>
                <td v-if="attendanceVisible('student')" class="px-2 py-2 font-medium">
                  {{ attendanceStudentName(r) }}
                </td>
                <td v-if="attendanceVisible('programme')" class="px-2 py-2">
                  {{
                    programmes.find((p: Programme) => p.id === r.programme)?.name ??
                    r.programme ??
                    '—'
                  }}
                </td>
                <td v-if="attendanceVisible('present')" class="px-2 py-2">
                  <UBadge :color="r.present ? 'success' : 'neutral'" variant="subtle">
                    {{ r.present ? 'Present' : 'Absent' }}
                  </UBadge>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard class="lg:col-span-2">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">
              Coaching assessment tracker — subject + score/grade
            </h2>
            <div class="flex flex-wrap items-center gap-2">
              <UInput
                v-model="progressSearch"
                size="sm"
                icon="i-lucide-search"
                placeholder="Filter assessments…"
                aria-label="Filter coaching assessments"
                class="w-48"
              />
              <span class="text-xs text-gray-500"
                >{{ filteredProgress.length }} assessment{{
                  filteredProgress.length === 1 ? '' : 's'
                }}</span
              >
              <ColumnVisibilityMenu
                v-model="progressVisibleKeys"
                :columns="progressColumns"
              />
            </div>
          </div>
        </template>
        <p v-if="filteredProgress.length === 0" class="text-sm text-gray-500">
          No coaching assessments recorded yet. Use “Progress & reports” to record subject
          scores/grades; WAEC/UTME results live on each candidate row above and in the
          exams tracker.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th v-if="progressVisible('student')" class="px-2 py-1.5 font-medium">
                  Student
                </th>
                <th v-if="progressVisible('programme')" class="px-2 py-1.5 font-medium">
                  Programme
                </th>
                <th v-if="progressVisible('subject')" class="px-2 py-1.5 font-medium">
                  Subject
                </th>
                <th v-if="progressVisible('score')" class="px-2 py-1.5 font-medium">
                  Score
                </th>
                <th v-if="progressVisible('grade')" class="px-2 py-1.5 font-medium">
                  Grade
                </th>
                <th v-if="progressVisible('date')" class="px-2 py-1.5 font-medium">
                  Date
                </th>
                <th v-if="progressVisible('remarks')" class="px-2 py-1.5 font-medium">
                  Remarks
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(r, i) in filteredProgress"
                :key="r.id"
                :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td v-if="progressVisible('student')" class="px-2 py-2 font-medium">
                  {{ r.student_name ?? '—' }}
                </td>
                <td v-if="progressVisible('programme')" class="px-2 py-2">
                  {{ r.programme_name ?? '—' }}
                </td>
                <td v-if="progressVisible('subject')" class="px-2 py-2">
                  {{ r.assessment ?? '—' }}
                </td>
                <td v-if="progressVisible('score')" class="px-2 py-2 tabular-nums">
                  {{ r.score ?? '—'
                  }}<span v-if="r.max_score != null"> / {{ r.max_score }}</span>
                </td>
                <td v-if="progressVisible('grade')" class="px-2 py-2">
                  <UBadge v-if="progressGrade(r)" color="primary" variant="subtle">
                    {{ progressGrade(r) }}
                  </UBadge>
                  <span v-else class="text-gray-400">—</span>
                </td>
                <td v-if="progressVisible('date')" class="px-2 py-2">
                  {{ r.progress_date ?? '—' }}
                </td>
                <td v-if="progressVisible('remarks')" class="px-2 py-2 text-xs">
                  {{ r.remarks ?? '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </div>

    <!-- PROGRAMME MODAL -->
    <UModal
      v-model:open="showProgramme"
      title="Add coaching programme"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Programme name" class="sm:col-span-2">
            <UInput
              v-model="programmeForm.name"
              class="w-full"
              placeholder="School leavers WAEC/UTME coaching"
            />
          </UFormField>
          <UFormField label="Exam">
            <USelect v-model="programmeForm.exam" :items="examOptions" class="w-full" />
          </UFormField>
          <UFormField label="Year">
            <UInput v-model="programmeForm.year" type="number" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showProgramme = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save programme"
            :loading="programmeSaving"
            @click="saveProgramme"
          />
        </div>
      </template>
    </UModal>

    <!-- FACILITATOR MODAL -->
    <UModal
      v-model:open="showFacilitator"
      :title="editingFacilitatorId ? 'Edit facilitator' : 'Add facilitator'"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Person" class="sm:col-span-2">
            <EntitySelect
              v-model="facilitatorForm.person"
              :items="personOptions"
              server-search
              :loading="personPending"
              placeholder="Type a name to search…"
              class="w-full"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UFormField label="Programme" required>
            <USelect
              v-model="facilitatorForm.programme"
              :items="programmeOptions"
              placeholder="Choose programme…"
              :disabled="Boolean(editingFacilitatorId)"
              class="w-full"
            />
            <p v-if="programmeOptions.length === 0" class="mt-1 text-xs text-amber-600">
              No coaching programmes loaded yet — add a programme first.
            </p>
          </UFormField>
          <UFormField label="Subjects (select one or more)">
            <EntitySelect
              v-model="facilitatorForm.subjects"
              :items="facilitatorSubjectItems"
              multiple
              placeholder="Select subjects…"
              search-placeholder="Type a subject…"
              :disabled="facilitatorForm.all_subjects"
              class="w-full"
            />
            <label class="mt-2 flex items-center gap-2 text-sm">
              <input
                v-model="facilitatorForm.all_subjects"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              Covers all subjects in this programme
            </label>
          </UFormField>
          <UFormField label="Call status">
            <USelect
              v-model="facilitatorForm.call_status"
              :items="[
                { label: 'Registered', value: 'registered' },
                { label: 'Called', value: 'called' },
                { label: 'Confirmed', value: 'confirmed' },
                { label: 'Declined', value: 'declined' },
              ]"
              class="w-full"
            />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showFacilitator = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save facilitator"
            :loading="facilitatorSaving"
            @click="saveFacilitator"
          />
        </div>
      </template>
    </UModal>

    <!-- SLOT MODAL -->
    <UModal v-model:open="showSlot" title="Add timetable slot" :dismissible="false">
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Programme">
            <USelect
              v-model="slotForm.programme"
              :items="programmeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Subject">
            <USelect
              v-model="slotForm.subject"
              :items="requiredSubjectOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Facilitator (optional)" class="sm:col-span-2">
            <EntitySelect
              v-model="slotForm.facilitator"
              :items="personOptions"
              server-search
              :loading="personPending"
              placeholder="Type a name to search…"
              class="w-full"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UFormField label="Day">
            <USelect v-model="slotForm.day_of_week" :items="dayOptions" class="w-full" />
          </UFormField>
          <UFormField label="Location">
            <UInput v-model="slotForm.location" class="w-full" />
          </UFormField>
          <UFormField label="Start (HH:MM)">
            <UInput v-model="slotForm.start_time" placeholder="09:00" class="w-full" />
          </UFormField>
          <UFormField label="End (HH:MM)">
            <UInput v-model="slotForm.end_time" placeholder="12:00" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showSlot = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save slot"
            :loading="slotSaving"
            @click="saveSlot"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="showStudentSubjects"
      :title="`Coaching subjects — ${editingStudent?.person_name ?? 'Student'}`"
      :dismissible="false"
    >
      <template #body>
        <UFormField label="Subjects taken (select one or more)">
          <EntitySelect
            v-model="studentSubjectForm"
            :items="subjectOptions"
            multiple
            placeholder="Select subjects…"
            search-placeholder="Type a subject…"
            class="w-full"
          />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showStudentSubjects = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save subjects"
            :loading="studentSubjectSaving"
            @click="saveStudentSubjects"
          />
        </div>
      </template>
    </UModal>

    <ExamResultModal
      v-model:open="resultModalOpen"
      :result="resultEditing"
      :locked-person="resultLockedPerson"
      @saved="refresh()"
    />
    <CandidateChecklistModal
      v-model:open="checklistOpen"
      :row="checklistRow"
      @updated="onChecklistUpdated"
    />
  </div>
</template>
