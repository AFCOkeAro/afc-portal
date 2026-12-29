import { followUpFormSchema } from '@afc/shared'
import { throwValidation } from '../../../../utils/portal'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'
import { logFollowUp } from '../../../../utils/visitor-journey'

/** POST /api/telegram/mini/newcomers/follow-up — log a newcomer contact. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canLogNewcomerFollowUp) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot log newcomer follow-ups',
      data: { code: 'forbidden' },
    })
  }
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const visitorId = typeof body.visitor === 'string' ? body.visitor : ''
  if (!visitorId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A newcomer id is required',
      data: { code: 'validation_error' },
    })
  }
  const parsed = followUpFormSchema.safeParse({
    contact_channel: body.contact_channel,
    outcome: body.outcome,
    contact_at: body.contact_at,
    notes: body.notes,
    next_step: body.next_step,
    next_follow_up_at: body.next_follow_up_at,
    welfare_case: body.welfare_case,
  })
  if (!parsed.success) throwValidation(parsed.error)
  const result = await logFollowUp(event, access.scope, {
    visitorId,
    contactChannel: parsed.data.contact_channel,
    outcome: parsed.data.outcome,
    contactAt: parsed.data.contact_at,
    notes: parsed.data.notes,
    nextStep: parsed.data.next_step,
    nextFollowUpAt: parsed.data.next_follow_up_at,
    welfareCase: parsed.data.welfare_case,
  })
  return { data: result }
})
