export interface CandidateChecklistRow {
  id: string
  person?: string | null
  person_name: string | null
  checklist: Record<string, boolean>
  progress: { done: number; total: number; percent: number }
}
