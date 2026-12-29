import { z } from 'zod'
import { feedbackQuestionSchema } from '@afc/shared'
import {
  can,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { collaboratorHasArea } from '../../../utils/event-access'

const patchSchema = z.object({
  report_fields: z.array(feedbackQuestionSchema).max(20),
})

/**
 * PATCH /api/events/:id/report-fields — save the unit-report question
 * set (0174). Same narrow-route shape as feedback-questions: the full
 * event PATCH requires the whole form, so the Reports tab saves here.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const collaboratorOk = await collaboratorHasArea(event, scope, id, 'details')
  if (!scope.isArea && !collaboratorOk) {
    if (!can(scope, 'events', 'update')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot change report fields on this event',
        data: { code: 'forbidden' },
      })
    }
  }

  const parsed = patchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const keys = new Set<string>()
  for (const field of parsed.data.report_fields) {
    if (keys.has(field.key)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Two report fields share the same key',
        data: {
          code: 'duplicate_field_key',
          fields: { report_fields: `Duplicate key ${field.key}` },
        },
      })
    }
    keys.add(field.key)
  }

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'events',
      id,
      {
        report_fields: parsed.data.report_fields,
      },
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
})
