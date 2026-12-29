import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'

/** GET /api/youth/mindshift — monthly MINDShift records with prep checklists. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const token = await initiativeToken(event)
  try {
    const [monthsRes, checklistRes, feedbackRes] = await Promise.all([
      directusFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/youth_mindshift_months',
        {
          accessToken: token,
          query: { fields: '*', sort: '-month', limit: -1 },
        },
      ),
      directusFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/youth_mindshift_checklist',
        {
          accessToken: token,
          query: { fields: '*', sort: 'position', limit: -1 },
        },
      ),
      directusFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/youth_mindshift_feedback',
        {
          accessToken: token,
          query: { fields: '*', sort: '-created_at', limit: -1 },
        },
      ).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    ])
    const checklistByMonth = new Map<string, Array<Record<string, unknown>>>()
    for (const item of checklistRes.data ?? []) {
      const key = String(item.month ?? '')
      const list = checklistByMonth.get(key) ?? []
      list.push({ ...item, id: String(item.id) })
      checklistByMonth.set(key, list)
    }
    const feedbackByMonth = new Map<string, Array<Record<string, unknown>>>()
    for (const item of feedbackRes.data ?? []) {
      const key = String(item.month ?? '')
      const list = feedbackByMonth.get(key) ?? []
      list.push({ ...item, id: String(item.id) })
      feedbackByMonth.set(key, list)
    }
    const data = (monthsRes.data ?? []).map((row) => {
      const id = String(row.id)
      const feedback = feedbackByMonth.get(id) ?? []
      const rated = feedback.filter((f) => Number(f.rating) > 0)
      const avg =
        rated.length > 0
          ? Number(
              (
                rated.reduce((sum, f) => sum + Number(f.rating || 0), 0) / rated.length
              ).toFixed(1),
            )
          : null
      return {
        ...row,
        id,
        checklist: checklistByMonth.get(id) ?? [],
        feedback,
        feedback_count: feedback.length,
        feedback_avg: avg,
      }
    })
    return { data, meta: { total: data.length } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_mindshift', '0196')
  }
})
