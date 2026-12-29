import type { H3Event } from 'h3'
import { examBreakdown } from '@afc/shared'
import { directusFetch } from './directus'
import { initiativeToken } from './youth-initiatives'
import type { PortalScope } from './portal'

export interface CoachingSyncInput {
  personId: string | null
  exam: string
  scores: unknown
}

function subjectNamesFromScores(exam: string, scores: unknown): string[] {
  const breakdown = examBreakdown(exam, scores)
  return [
    ...new Set(
      breakdown.subjects
        .map((row) => row.subject.trim())
        .filter((subject) => subject.length > 0),
    ),
  ]
}

function mergeSubjects(existing: unknown, incoming: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const add = (value: unknown) => {
    const subject = String(value ?? '').trim()
    if (!subject) return
    const key = subject.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push(subject)
  }
  if (Array.isArray(existing)) for (const value of existing) add(value)
  for (const subject of incoming) add(subject)
  return out
}

/**
 * When a WAEC/UTME result is recorded:
 *  - store the subject list on the person (people.waec_subjects / utme_subjects)
 *  - auto-enrol the candidate in the matching active coaching programme
 *    (coaching_students.subjects) so subject/facilitator coverage can be reported.
 * Best-effort: result saving must not fail if sync fails.
 */
export async function syncExamSubjectsForCandidate(
  event: H3Event,
  _scope: PortalScope,
  input: CoachingSyncInput,
): Promise<void> {
  try {
    if (input.exam !== 'waec' && input.exam !== 'utme') return
    const personId = input.personId
    if (!personId) return
    const subjects = subjectNamesFromScores(input.exam, input.scores)
    if (subjects.length === 0) return
    const token = await initiativeToken(event)
    const column = input.exam === 'waec' ? 'waec_subjects' : 'utme_subjects'

    const personRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/people/${personId}`, {
      accessToken: token,
      query: { fields: `id,${column}` },
    }).catch(() => ({ data: null }))
    const person = personRes.data
    if (person) {
      const merged = mergeSubjects(person[column], subjects)
      await directusFetch(event, `/items/people/${personId}`, {
        method: 'PATCH',
        accessToken: token,
        body: { [column]: merged, updated_at: new Date().toISOString() },
      }).catch(() => null)
    }

    const programmeRes = await directusFetch<{
      data: Array<{ id: string }>
    }>(event, '/items/coaching_programmes', {
      accessToken: token,
      query: {
        filter: {
          _and: [{ status: { _eq: 'active' } }, { exam: { _in: [input.exam, 'both'] } }],
        },
        fields: 'id',
        sort: '-year,-created_at',
        limit: 1,
      },
    }).catch(() => ({ data: [] }))
    const programmeId = programmeRes.data?.[0]?.id
    if (!programmeId) return

    const existingRes = await directusFetch<{
      data: Array<{ id: string; subjects?: unknown }>
    }>(event, '/items/coaching_students', {
      accessToken: token,
      query: {
        filter: {
          programme: { _eq: programmeId },
          person: { _eq: personId },
        },
        fields: 'id,subjects',
        limit: 1,
      },
    }).catch(() => ({ data: [] }))
    const now = new Date().toISOString()
    const existing = existingRes.data?.[0]
    if (existing) {
      const merged = mergeSubjects(existing.subjects, subjects)
      await directusFetch(event, `/items/coaching_students/${existing.id}`, {
        method: 'PATCH',
        accessToken: token,
        body: { subjects: merged, updated_at: now },
      }).catch(() => null)
    } else {
      await directusFetch(event, '/items/coaching_students', {
        method: 'POST',
        accessToken: token,
        body: {
          programme: programmeId,
          person: personId,
          subjects,
          registration_date: now.slice(0, 10),
          status: 'active',
          created_at: now,
          updated_at: now,
        },
      }).catch(() => null)
    }
  } catch {
    // Subject sync is best-effort.
  }
}
