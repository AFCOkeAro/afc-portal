import {
  deleteItem,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../utils/portal'

/** DELETE /api/outreach-weekly-reports/:id — remove a secretary weekly report. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'outreach_weekly_reports', 'delete')
  const id = String(getRouterParam(event, 'id') ?? '').trim()
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A report id is required' })
  try {
    await findScopedItem(event, scope, 'outreach_weekly_reports', id, {
      fields: ['id', 'branch', 'zone'],
    })
    await deleteItem(event, scope, 'outreach_weekly_reports', id)
    return { data: { deleted: true, id } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'outreach_weekly_report_store', '0291')
  }
})
