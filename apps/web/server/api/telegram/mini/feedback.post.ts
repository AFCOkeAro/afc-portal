import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

const schema = z.object({
  event: z.string().uuid('Choose an event'),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  message: z.string().trim().max(4000).optional(),
  contact: z.string().trim().max(200).optional(),
})

/** POST /api/telegram/mini/feedback — submit event feedback from the mini app. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canSubmitFeedback) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Link this chat to submit feedback',
      data: { code: 'forbidden' },
    })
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
  const eventRow = await directusFetch<{
    data: {
      id: string
      title?: string | null
      status?: string | null
      branch?: string | null
      feedback_enabled?: boolean | null
    } | null
  }>(event, `/items/events/${form.event}`, {
    accessToken: token,
    query: { fields: 'id,title,status,branch,feedback_enabled' },
  })
    .then((res) => res.data)
    .catch(() => null)
  if (!eventRow || eventRow.status !== 'published') {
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
  const eventBranch = eventRow.branch ? String(eventRow.branch) : null
  if (eventBranch && !miniBranchInScope(access, eventBranch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That event is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  let zone: string | null = null
  if (eventBranch) {
    const branchRow = await directusFetch<{ data: { zone?: string | null } | null }>(
      event,
      `/items/branches/${eventBranch}`,
      { accessToken: token, query: { fields: 'zone' } },
    ).catch(() => ({ data: null }))
    zone = branchRow.data?.zone ? String(branchRow.data.zone) : null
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
          branch: eventBranch,
          zone,
          name: access.recipient.name,
          message: form.message?.trim() || null,
          rating: form.rating ?? null,
          contact: form.contact?.trim() || null,
          answers: null,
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
