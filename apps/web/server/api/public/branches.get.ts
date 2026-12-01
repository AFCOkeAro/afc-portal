import { directusFetch } from '../../utils/directus'

/**
 * GET /api/public/branches — active branch names/codes for the public
 * membership form. Read-only, no PII. The server token is used because the
 * public role has no read grant on branches; only id/name/code leave this
 * route.
 */
export default defineEventHandler(async (event) => {
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The branch list is not available right now.',
      data: { code: 'branches_unavailable' },
    })
  }

  const response = await directusFetch<{
    data: Array<{ id: string; name: string; code: string }>
  }>(event, '/items/branches', {
    accessToken: serverToken,
    query: {
      filter: JSON.stringify({ status: { _eq: 'active' } }),
      fields: 'id,name,code',
      sort: 'name',
      limit: -1,
    },
  })

  return {
    data: (response.data ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      code: row.code,
    })),
  }
})
