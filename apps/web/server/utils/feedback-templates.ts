import { feedbackQuestionTypeHasOptions, type FeedbackQuestion } from '@afc/shared'
import type { H3Event } from 'h3'
import { directusAdminToken } from './directus-admin'
import { can, type PortalScope } from './portal'

export interface FeedbackTemplateRow {
  id: string
  name: string
  description: string | null
  questions: FeedbackQuestion[]
  created_by?: string | null
  created_at?: string | null
  updated_at?: string | null
}

export function canReadFeedbackTemplates(scope: PortalScope): boolean {
  return can(scope, 'events', 'read') || can(scope, 'youth_profiles', 'read')
}

export function canWriteFeedbackTemplates(scope: PortalScope): boolean {
  return (
    can(scope, 'events', 'update') ||
    can(scope, 'youth_profiles', 'create') ||
    can(scope, 'youth_profiles', 'update')
  )
}

export function requireFeedbackTemplateRead(scope: PortalScope): void {
  if (canReadFeedbackTemplates(scope)) return
  throw createError({
    statusCode: 403,
    statusMessage: 'Your role cannot read feedback templates',
    data: { code: 'forbidden' },
  })
}

export function requireFeedbackTemplateWrite(scope: PortalScope): void {
  if (canWriteFeedbackTemplates(scope)) return
  throw createError({
    statusCode: 403,
    statusMessage: 'Your role cannot edit feedback templates',
    data: { code: 'forbidden' },
  })
}

/** Privileged token for the custom table (falls back to the server token). */
export async function feedbackTemplateToken(event: H3Event): Promise<string> {
  try {
    return await directusAdminToken(event)
  } catch {
    return String(useRuntimeConfig(event).directusServerToken ?? '')
  }
}

export function normalizeTemplateQuestions(
  questions: FeedbackQuestion[],
): FeedbackQuestion[] {
  const keys = new Set<string>()
  return questions.map((question) => {
    const key = question.key.trim()
    if (keys.has(key)) {
      throw createError({
        statusCode: 400,
        statusMessage: `Two feedback questions share the key "${key}"`,
        data: { code: 'duplicate_question_key' },
      })
    }
    keys.add(key)
    if (
      feedbackQuestionTypeHasOptions(question.type) &&
      !(question.options ?? []).some((option) => option.trim() !== '')
    ) {
      throw createError({
        statusCode: 400,
        statusMessage: `"${question.label}" needs at least one option`,
        data: { code: 'question_options_required' },
      })
    }
    return {
      key,
      label: question.label.trim(),
      type: question.type,
      ...(feedbackQuestionTypeHasOptions(question.type)
        ? {
            options: (question.options ?? [])
              .map((option) => option.trim())
              .filter((option) => option !== ''),
          }
        : {}),
      required: question.required === true,
      allow_note: question.allow_note === true,
    }
  })
}

export function mapFeedbackTemplate(row: Record<string, unknown>): FeedbackTemplateRow {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    description:
      row.description === null || row.description === undefined
        ? null
        : String(row.description),
    questions: Array.isArray(row.questions) ? (row.questions as FeedbackQuestion[]) : [],
    created_by: row.created_by ? String(row.created_by) : null,
    created_at: row.created_at ? String(row.created_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
  }
}
