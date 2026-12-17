import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  agentTokenFromHeader,
  printJobFields,
  resolvePrintAgent,
  type PrintJobRow,
} from '../../../../utils/event-print'
import { throwStoreUnavailable } from '../../../../utils/portal'

/**
 * GET /api/events/:id/print-agent/next — claim the oldest queued badge job.
 * Auth: x-afc-print-agent-token (or Authorization: Bearer). The agent prints
 * automatically after claiming; one active agent per event is expected.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  const agent = await resolvePrintAgent(event, id, agentTokenFromHeader(event))
  const accessToken = await directusAdminToken(event)
  const now = new Date().toISOString()
  try {
    await directusFetch(event, `/items/event_print_agents/${agent.id}`, {
      method: 'PATCH',
      accessToken,
      body: { last_seen_at: now },
    }).catch(() => null)
    const queued = await directusFetch<{ data: PrintJobRow[] }>(
      event,
      '/items/event_print_jobs',
      {
        accessToken,
        query: {
          filter: { event: { _eq: id }, status: { _eq: 'queued' } },
          fields: printJobFields(),
          sort: 'created_at',
          limit: 1,
        },
      },
    )
    const job = queued.data[0]
    if (!job) return { data: null }
    const updated = await directusFetch<{ data: PrintJobRow }>(
      event,
      `/items/event_print_jobs/${String(job.id)}`,
      {
        method: 'PATCH',
        accessToken,
        body: {
          status: 'printing',
          agent: agent.id,
          claimed_at: now,
          attempts: Number(job.attempts ?? 0) + 1,
          updated_at: now,
        },
      },
    )
    const templateRows = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_print_templates',
      {
        accessToken,
        query: { filter: { event: { _eq: id } }, fields: '*', limit: 1 },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    return { data: updated.data, meta: { template: templateRows.data[0] ?? null } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_jobs', '0189')
  }
})
