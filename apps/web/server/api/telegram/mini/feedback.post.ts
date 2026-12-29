import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'
import { findAttendeeEventAccess } from '../../../utils/event-attendee'

const schema = z.object({
  event: z.string().uuid('Choose an event'),
  branch: z.string().uuid().optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  message: z.string().trim().max(4000).optional(),
  contact: z.string().trim().max(200).optional(),
  answers: z.record(z.unknown()).optional(),
})

/** POST /api/telegram/mini/feedback — submit event feedback from the mini app. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the feedback fields',
      data: { code: 'validation_error' },
    })
  }
  const form = parsed.data
  const token = access.scope.token
  const attendeeContext = access.personId
    ? await findAttendeeEventAccess(event, token, access.personId, form.event)
    : null
  const isAttendee = Boolean(attendeeContext)
  if (!access.canSubmitFeedback && !isAttendee) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Link this chat to submit feedback',
      data: { code: 'forbidden' },
    })
  }
  const eventRow = await directusFetch<{
    data: {
      id: string
      title?: string | null
      status?: string | null
      branch?: string | null
      feedback_enabled?: boolean | null
      feedback_questions?: unknown
    } | null
  }>(event, `/items/events/${form.event}`, {
    accessToken: token,
    query: { fields: 'id,title,status,branch,feedback_enabled,feedback_questions' },
  })
    .then((res) => res.data)
    .catch(() => null)
  const eventOpen =
    eventRow?.status === 'published' || (isAttendee && eventRow?.status === 'closed')
  if (!eventRow || !eventOpen) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That event is not open for feedback',
      data: { code: 'event_not_open' },
    })
  }
  if (eventRow.feedback_enabled === false) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Feedback is not enabled for that event',
      data: { code: 'feedback_disabled' },
    })
  }
  const questions = Array.isArray(eventRow.feedback_questions)
    ? (eventRow.feedback_questions as Array<Record<string, unknown>>)
    : []
  const eventBranch = eventRow.branch ? String(eventRow.branch) : null
  const branchQuestion = questions.find((question) => question?.type === 'branch')
  const branchAnswerValue = branchQuestion?.key
    ? form.answers?.[String(branchQuestion.key)]
    : undefined
  const branchAnswer =
    typeof branchAnswerValue === 'string' && branchAnswerValue.trim() !== ''
      ? branchAnswerValue.trim()
      : null
  let branchId = eventBranch
  if (branchId) {
    if (!isAttendee && !miniBranchInScope(access, branchId)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That event is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
  } else if (branchAnswer || form.branch) {
    const chosen = branchAnswer ?? String(form.branch)
    if (!isAttendee && !miniBranchInScope(access, chosen)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
    branchId = chosen
  }
  let zone: string | null = null
  if (branchId) {
    const branchRow = await directusFetch<{ data: { zone?: string | null } | null }>(
      event,
      `/items/branches/${branchId}`,
      { accessToken: token, query: { fields: 'zone' } },
    ).catch(() => ({ data: null }))
    if (!branchRow.data && isAttendee && branchId !== eventBranch) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose a valid branch and submit again',
        data: { code: 'invalid_branch' },
      })
    }
    zone = branchRow.data?.zone ? String(branchRow.data.zone) : null
  }
  const questionKeys = new Set<string>()
  for (const question of questions) {
    const key = String(question?.key ?? '')
    if (!key) continue
    questionKeys.add(key)
    if (question?.allow_note === true) questionKeys.add(`${key}__note`)
  }
  const answerFilled = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some((entry) => String(entry).trim() !== '')
    if (typeof value === 'boolean') return true
    return value !== undefined && value !== null && String(value).trim() !== ''
  }
  const missingRequired = questions.filter(
    (question) =>
      question?.required === true &&
      question?.key &&
      !answerFilled(form.answers?.[String(question.key)]),
  )
  if (missingRequired.length > 0) {
    throw createError({
      statusCode: 400,
      statusMessage: `Please answer: ${missingRequired
        .map((question) => String(question.label ?? question.key))
        .join(', ')}`,
      data: { code: 'feedback_required_questions' },
    })
  }
  const answers: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(form.answers ?? {})) {
    if (questionKeys.has(key) && answerFilled(value)) {
      answers[key] = value
    }
  }
  const attendeeRegistrationId = attendeeContext?.registration.id ?? null
  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/event_feedback',
    {
      accessToken: token,
      query: {
        filter: attendeeRegistrationId
          ? {
              event: { _eq: form.event },
              registration: { _eq: attendeeRegistrationId },
            }
          : {
              event: { _eq: form.event },
              name: { _eq: access.recipient.name },
              source: { _eq: 'telegram' },
            },
        fields: 'id',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ id: string }> }))
  if (existing.data?.[0]) {
    throw createError({
      statusCode: 409,
      statusMessage: 'You have already submitted feedback for this event',
      data: { code: 'feedback_already_submitted' },
    })
  }
  try {
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/event_feedback',
      {
        method: 'POST',
        accessToken: token,
        body: {
          event: form.event,
          branch: branchId,
          zone,
          name: access.recipient.name,
          message: form.message?.trim() || null,
          rating: form.rating ?? null,
          contact: form.contact?.trim() || null,
          answers: Object.keys(answers).length > 0 ? answers : null,
          registration: attendeeRegistrationId,
          ticket_code: attendeeContext?.registration.ticket_code ?? null,
          source: 'telegram',
        },
      },
    )
    return { data: { id: String(created.data.id) } }
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: 'Feedback storage is temporarily unavailable',
      data: { code: 'store_unavailable' },
    })
  }
})
