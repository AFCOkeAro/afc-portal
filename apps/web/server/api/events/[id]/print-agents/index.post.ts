import { z } from 'zod'
import { COLLECTIONS } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  hashPrintAgentToken,
  newPrintAgentToken,
  PRINT_AGENT_SAFE_FIELDS,
  safeAgent,
  type PrintAgentRow,
} from '../../../../utils/event-print'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../../../utils/portal'

const schema = z.object({
  label: z.string().trim().min(1).max(120).default('Badge print desk'),
})

/**
 * POST /api/events/:id/print-agents — create a local print agent. The
 * bearer token is returned once; only its SHA-256 hash is stored.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  requireCan(scope, COLLECTIONS.eventDevices, 'create')
  const parsed = schema.safeParse((await readBody(event).catch(() => ({}))) ?? {})
  if (!parsed.success) throwValidation(parsed.error)
  try {
    await findScopedItem(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0189')
  }
  const token = newPrintAgentToken()
  const now = new Date().toISOString()
  try {
    const accessToken = await directusAdminToken(event)
    const created = await directusFetch<{ data: PrintAgentRow }>(
      event,
      '/items/event_print_agents',
      {
        method: 'POST',
        accessToken,
        body: {
          event: id,
          label: parsed.data.label,
          token_hash: hashPrintAgentToken(token),
          status: 'active',
          created_by: scope.session.user.id,
          created_at: now,
        },
      },
    )
    const row = await directusFetch<{ data: PrintAgentRow }>(
      event,
      `/items/event_print_agents/${String(created.data.id)}`,
      { accessToken, query: { fields: PRINT_AGENT_SAFE_FIELDS.join(',') } },
    ).catch(() => ({ data: created.data }))
    return {
      data: {
        agent: safeAgent(row.data),
        token,
        token_shown_once: true,
      },
    }
  } catch (error) {
    const message = String((error as { message?: string })?.message ?? '')
    if (/duplicate|unique/i.test(message)) {
      throw createError({
        statusCode: 409,
        statusMessage: 'An active print agent with that label already exists',
        data: { code: 'print_agent_label_taken' },
      })
    }
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_agents', '0189')
  }
})
