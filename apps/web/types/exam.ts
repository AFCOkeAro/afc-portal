export interface ExamBreakdownSubject {
  subject: string
  grade?: string
  score?: number
  credit?: boolean
}

export interface ExamBreakdown {
  exam: string
  subjects: ExamBreakdownSubject[]
  subjectCount: number
  credits: number
  englishCredit: boolean
  mathsCredit: boolean
  fiveCredits: boolean
  totalScore: number | null
}

export interface ExamResultRow {
  id: string
  person: string | null
  campus_student: string | null
  person_name: string | null
  exam: string
  exam_body: string | null
  exam_year: number | null
  scores: Record<string, unknown>
  aggregate: string | null
  status: string
  institution: string | null
  course: string | null
  candidate_number: string | null
  breakdown: ExamBreakdown
}

export interface ExamResultLockedPerson {
  id: string
  name?: string | null
}
