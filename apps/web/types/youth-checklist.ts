export interface CandidateChecklistRow {
  id: string
  person?: string | null
  person_name: string | null
  checklist: Record<string, boolean>
  checklist_year?: number
  progress: { done: number; total: number; percent: number }
}
