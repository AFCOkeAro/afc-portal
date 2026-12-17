import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'

/** GET /api/youth/book-club — quarterly youth book club reviews. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const token = await initiativeToken(event)
  try {
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_book_club_quarters',
      {
        accessToken: token,
        query: { fields: '*', sort: '-quarter', limit: -1 },
      },
    )
    const data = (res.data ?? []).map((row) => ({ ...row, id: String(row.id) }))
    return { data, meta: { total: data.length } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_book_club', '0196')
  }
})
