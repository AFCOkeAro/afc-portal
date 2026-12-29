import { z } from 'zod'
import { directusFetch } from '../../utils/directus'
import { directusAdminToken } from '../../utils/directus-admin'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import { applyPublicCors } from '../../utils/public-cors'
import { verifyTurnstileIfConfigured } from '../../utils/turnstile'

function filterFeedbackAnswers(
  rawQuestions: unknown,
  rawAnswers: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const questions = Array.isArray(rawQuestions)
    ? (rawQuestions as Array<Record<string, unknown>>)
    : []
  const allowed = new Set<string>()
  for (const question of questions) {
    const key = String(question.key ?? '')
    if (!key) continue
    allowed.add(key)
    if (question.allow_note === true) allowed.add(`${key}__note`)
  }
  const answers: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(rawAnswers ?? {})) {
    if (allowed.has(key)) answers[key] = value
  }
  return answers
}

const schema = z.object({
  month: z.string().uuid('Choose a MINDShift month'),
  respondent_name: z
    .string()
    .trim()
    .max(120)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  answers: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
    )
    .optional(),
  turnstile_token: z.string().optional(),
})

/** POST /api/public/mindshift-feedback — public feedback response for a MINDShift month. */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const headers = event.node.req.headers as Record<string, string | string[] | undefined>
  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      headers,
      event.node.req.socket?.remoteAddress,
      'mindshift-feedback',
    ),
  )
  if (!limit.allowed) {
    setResponseHeader(
      event,
      'Retry-After',
      Math.max(1, Math.ceil(limit.retryAfterMs / 1000)),
    )
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many attempts — try again shortly',
    })
  }
  const raw = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted fields and submit again',
      data: {
        code: 'invalid_feedback',
        fields: Object.fromEntries(
          parsed.error.issues.map((issue) => [
            issue.path.join('.') || 'form',
            issue.message,
          ]),
        ),
      },
    })
  }
  const form = parsed.data
  await verifyTurnstileIfConfigured(event, raw, 'mindshift-feedback')
  const token = await directusAdminToken(event)
  const monthRes = await directusFetch<{
    data: { id: string; feedback_questions?: unknown } | null
  }>(event, `/items/youth_mindshift_months/${form.month}`, {
    accessToken: token,
    query: { fields: 'id,feedback_questions' },
  }).catch(() => ({ data: null }))
  if (!monthRes.data?.id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That MINDShift month was not found',
      data: { code: 'not_found' },
    })
  }
  const answers = filterFeedbackAnswers(monthRes.data.feedback_questions, form.answers)
  try {
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/youth_mindshift_feedback',
      {
        method: 'POST',
        accessToken: token,
        body: {
          month: form.month,
          respondent_name: form.respondent_name,
          rating: form.rating,
          comment: form.comment,
          answers: Object.keys(answers).length > 0 ? answers : null,
          source: 'public',
          created_at: new Date().toISOString(),
        },
      },
    )
    return { data: { id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Feedback storage is temporarily unavailable',
      data: { code: 'store_unavailable' },
    })
  }
})
