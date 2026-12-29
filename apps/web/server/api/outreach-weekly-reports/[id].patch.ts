import { outreachWeeklyReportPatchSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'

/** PATCH /api/outreach-weekly-reports/:id — edit a weekly report. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'outreach_weekly_reports', 'update')
  const id = String(getRouterParam(event, 'id') ?? '').trim()
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A report id is required' })
  const parsed = outreachWeeklyReportPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  try {
    const existing = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'outreach_weekly_reports',
      id,
      {
        fields: [
          'id',
          'visited',
          'nothing_to_report',
          'challenges',
          'victories',
          'notes',
        ],
      },
    )
    const next = { ...existing, ...parsed.data }
    const hasContent =
      String(next.challenges ?? '').trim().length > 0 ||
      String(next.victories ?? '').trim().length > 0 ||
      String(next.notes ?? '').trim().length > 0
    if (!next.nothing_to_report && next.visited && !hasContent) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'Add a challenge or victory, or tick “Visited — nothing to report”.',
        data: { code: 'weekly_report_content_required' },
      })
    }
    const body = Object.fromEntries(
      Object.entries(parsed.data).filter(([, value]) => value !== undefined),
    )
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'outreach_weekly_reports',
      id,
      { ...body, updated_at: new Date().toISOString() },
    )
    return { data: updated }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'outreach_weekly_report_store', '0291')
  }
})
