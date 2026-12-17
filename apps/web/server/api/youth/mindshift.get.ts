import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'

/** GET /api/youth/mindshift — monthly MINDShift records with prep checklists. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const token = await initiativeToken(event)
  try {
    const [monthsRes, checklistRes] = await Promise.all([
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
    ])
    const checklistByMonth = new Map<string, Array<Record<string, unknown>>>()
    for (const item of checklistRes.data ?? []) {
      const key = String(item.month ?? '')
      const list = checklistByMonth.get(key) ?? []
      list.push({ ...item, id: String(item.id) })
      checklistByMonth.set(key, list)
    }
    const data = (monthsRes.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
      checklist: checklistByMonth.get(String(row.id)) ?? [],
    }))
    return { data, meta: { total: data.length } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_mindshift', '0196')
  }
})
