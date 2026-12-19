import { journeyAdvanceSchema } from '@afc/shared'
import { throwValidation } from '../../../../utils/portal'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'
import { advanceJourney } from '../../../../utils/visitor-journey'

/** POST /api/telegram/mini/newcomers/journey — advance a newcomer journey stage. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canAdvanceNewcomerJourney) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot advance the newcomer journey',
      data: { code: 'forbidden' },
    })
  }
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const visitorId = typeof body.id === 'string' ? body.id : ''
  if (!visitorId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A newcomer id is required',
      data: { code: 'validation_error' },
    })
  }
  const parsed = journeyAdvanceSchema.safeParse({
    to_stage: body.to_stage,
    note: body.note,
    pack_checklist: body.pack_checklist,
    dropoff_outcome: body.dropoff_outcome,
  })
  if (!parsed.success) throwValidation(parsed.error)
  const result = await advanceJourney(event, access.scope, {
    visitorId,
    toStage: parsed.data.to_stage,
    note: parsed.data.note,
    packChecklist: parsed.data.pack_checklist,
    dropoffOutcome: parsed.data.dropoff_outcome,
  })
  return { data: result }
})
