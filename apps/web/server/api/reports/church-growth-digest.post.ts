import { getPortalScope, requireCan } from '../../utils/portal'
import {
  resolveGrowthDigestYears,
  sendGrowthDigest,
} from '../../utils/church-growth-digest'

/** POST /api/reports/church-growth-digest — send the growth digest to leaders in scope now. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'growth_targets', 'update')
  const query = getQuery(event) as Record<string, unknown>
  const body = await readBody(event).catch(() => ({}))
  const input = {
    ...query,
    ...(body && typeof body === 'object' ? (body as Record<string, unknown>) : {}),
  }
  const years = resolveGrowthDigestYears(input)
  const dry = String(input.dry ?? '') === '1'
  try {
    const result = await sendGrowthDigest(event, {
      years,
      scope,
      filters: input,
      dry,
    })
    return { data: result }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Could not send the church growth digest',
      data: { code: 'growth_digest_failed' },
    })
  }
})
