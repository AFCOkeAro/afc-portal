import { z } from 'zod'
import { directusFetch } from '../../../../../../utils/directus'
import { directusAdminToken } from '../../../../../../utils/directus-admin'
import {
  agentTokenFromHeader,
  printJobFields,
  resolvePrintAgent,
  type PrintJobRow,
} from '../../../../../../utils/event-print'
import { throwStoreUnavailable, throwValidation } from '../../../../../../utils/portal'

const schema = z.object({
  ok: z.boolean(),
  error: z.string().trim().max(500).nullish(),
})

/** POST /api/events/:id/print-agent/jobs/:jobId/complete — print result. */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  const jobId = getRouterParam(event, 'jobId')
  if (!id || !jobId)
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and job ids are required',
    })
  const agent = await resolvePrintAgent(event, id, agentTokenFromHeader(event))
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const accessToken = await directusAdminToken(event)
  const now = new Date().toISOString()
  try {
    await directusFetch(event, `/items/event_print_agents/${agent.id}`, {
      method: 'PATCH',
      accessToken,
      body: { last_seen_at: now },
    }).catch(() => null)
    const rows = await directusFetch<{ data: PrintJobRow[] }>(
      event,
      '/items/event_print_jobs',
      {
        accessToken,
        query: {
          filter: { id: { _eq: jobId }, event: { _eq: id } },
          fields: printJobFields(),
          limit: 1,
        },
      },
    )
    const job = rows.data[0]
    if (!job) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That print job was not found for this event',
        data: { code: 'not_found' },
      })
    }
    if (job.status === 'printed' && parsed.data.ok) return { data: job }
    if (job.status === 'printing' && job.agent && job.agent !== agent.id) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That job is claimed by another print agent',
        data: { code: 'print_job_claimed_elsewhere' },
      })
    }
    const body = parsed.data.ok
      ? {
          status: 'printed',
          printed_at: now,
          last_error: null,
          updated_at: now,
        }
      : {
          status: Number(job.attempts ?? 0) >= 3 ? 'failed' : 'queued',
          last_error: parsed.data.error ?? 'Print failed',
          agent: null,
          claimed_at: null,
          updated_at: now,
        }
    const updated = await directusFetch<{ data: PrintJobRow }>(
      event,
      `/items/event_print_jobs/${jobId}`,
      { method: 'PATCH', accessToken, body },
    )
    return { data: updated.data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_jobs', '0189')
  }
})
