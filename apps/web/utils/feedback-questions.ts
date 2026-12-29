import { feedbackQuestionTypeHasOptions, type FeedbackQuestion } from '@afc/shared'

/**
 * Shared cleaning for feedback question lists before saving an event,
 * MINDShift month or template. Keys are trimmed, blank options are dropped
 * and radio/checkbox questions keep only their named options.
 */
export function normalizeFeedbackQuestions(
  questions: FeedbackQuestion[],
): FeedbackQuestion[] {
  return questions.map((question, index) => ({
    key: question.key.trim() || `q${index + 1}`,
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
  }))
}

/** Deep copy for loading a template without mutating the template row. */
export function cloneFeedbackQuestions(
  questions: FeedbackQuestion[],
): FeedbackQuestion[] {
  return questions.map((question) => ({
    ...question,
    ...(question.options ? { options: [...question.options] } : {}),
  }))
}
