import { createError, defineEventHandler, getQuery } from 'h3'
import { directusFetch } from '../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../utils/portal'

/**
 * Templates the current event communicator may use (AFC-1352).
 *
 * The compose modal is opened by staff who hold `event_registrations` read,
 * but they do not hold `message_templates` read (the Registration Assistant
 * is the live example). This route answers with the sendable registry rows
 * only and marks each one's missing variables, so the picker never offers a
 * template the send path will refuse.
 */

const TEMPLATE_FIELDS = [
  'id',
  'key',
  'channel',
  'category',
  'subject',
  'body',
  'variables',
  'approval_status',
  'provider_template_id',
  'active',
]

/** Tokens every registration can fill (the send path resolves them per row). */
const RESOLVABLE_TOKENS = new Set([
  'name',
  'first_name',
  'invitee_name',
  'event_name',
  'event_title',
  'event_date',
  'event_datetime',
  'event_line',
  'event_location',
  'branch_name',
  'ticket_code',
  'status',
  'participant_category',
  'participant_type',
  'qr_link',
])

interface TemplateRow {
  id: string
  key: string
  channel: 'email' | 'whatsapp' | 'sms'
  category: string | null
  subject: string | null
  body: string | null
  variables: string[] | null
  approval_status: string | null
  provider_template_id: string | null
  active: boolean | null
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_registrations', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const query = getQuery(event)
  const channel = typeof query.channel === 'string' ? query.channel : ''
  if (channel !== 'email' && channel !== 'whatsapp') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Channel must be email or whatsapp',
      data: { code: 'invalid_channel' },
    })
  }

  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })

  const filter: Record<string, unknown> = {
    channel: { _eq: channel },
    active: { _eq: true },
  }
  if (channel === 'whatsapp') {
    filter.approval_status = { _eq: 'approved' }
    filter.provider_template_id = { _nnull: true }
  }

  let rows: TemplateRow[]
  try {
    const response = await directusFetch<{ data: TemplateRow[] }>(
      event,
      '/items/message_templates',
      {
        accessToken: String(useRuntimeConfig(event).directusServerToken ?? ''),
        query: {
          filter,
          fields: TEMPLATE_FIELDS.join(','),
          sort: 'category,key',
          limit: -1,
        },
      },
    )
    rows = response.data ?? []
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: 'The message template registry is unavailable',
      data: { code: 'template_store_unavailable' },
    })
  }

  return {
    data: rows.map((row) => {
      const variables = Array.isArray(row.variables) ? row.variables : []
      const missing = variables.filter((name) => !RESOLVABLE_TOKENS.has(name))
      return {
        id: row.id,
        key: row.key,
        channel: row.channel,
        category: row.category,
        subject: row.subject,
        body: row.body,
        variables,
        approval_status: row.approval_status,
        available: missing.length === 0,
        missing_variables: missing,
      }
    }),
  }
})
