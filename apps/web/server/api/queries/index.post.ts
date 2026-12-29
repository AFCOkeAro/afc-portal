import { z } from 'zod'
import {
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { directusFetch } from '../../utils/directus'
import { parseQuerySpec } from '../../utils/query-builder'

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500).optional(),
  chart_type: z.enum(['scorecard', 'bar', 'donut', 'table', 'trend', 'progress']),
  spec: z.unknown(),
})

/** POST /api/queries — save a query (validated spec) for the owner. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const spec = parseQuerySpec(parsed.data.spec)
  const now = new Date().toISOString()
  try {
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/saved_queries',
      {
        method: 'POST',
        accessToken: scope.token,
        body: {
          user: scope.session.user.id,
          name: parsed.data.name,
          description: parsed.data.description ?? null,
          spec,
          chart_type: parsed.data.chart_type,
          created_at: now,
          updated_at: now,
        },
      },
    )
    return { data: created.data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'query_store', '0176')
  }
})
