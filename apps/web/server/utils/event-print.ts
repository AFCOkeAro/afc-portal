import { createHash, randomBytes } from 'node:crypto'
import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'

export interface PrintAgentRow {
  id: string
  event: string
  label: string
  status: 'active' | 'retired'
  last_seen_at?: string | null
  created_at?: string | null
  retired_at?: string | null
}

export interface PrintJobRow {
  id: string
  event: string
  registration: string | null
  ticket_code: string
  participant_name: string
  event_name: string | null
  branch_name?: string | null
  team_name?: string | null
  room_code?: string | null
  room_name?: string | null
  category_name?: string | null
  label_size: string
  template: string
  status: 'queued' | 'printing' | 'printed' | 'failed' | 'cancelled'
  is_reprint: boolean
  attempts: number
  last_error: string | null
  source: string
  agent: string | null
  created_at: string
  claimed_at: string | null
  printed_at: string | null
}

export const PRINT_AGENT_SAFE_FIELDS = [
  'id',
  'event',
  'label',
  'status',
  'last_seen_at',
  'created_at',
  'retired_at',
] as const

export const PRINT_JOB_FIELDS = [
  'id',
  'event',
  'registration',
  'ticket_code',
  'participant_name',
  'event_name',
  'branch_name',
  'team_name',
  'room_code',
  'room_name',
  'category_name',
  'label_size',
  'template',
  'status',
  'is_reprint',
  'attempts',
  'last_error',
  'source',
  'agent',
  'created_at',
  'claimed_at',
  'printed_at',
] as const

export function newPrintAgentToken(): string {
  return `afcprint_${randomBytes(32).toString('base64url')}`
}

export function hashPrintAgentToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Resolve an active print agent for this event from its bearer token. */
export async function resolvePrintAgent(
  event: H3Event,
  eventId: string,
  token: string,
): Promise<PrintAgentRow> {
  if (typeof token !== 'string' || token.trim().length < 20) {
    throw createError({
      statusCode: 403,
      statusMessage: 'A valid print agent credential is required',
      data: { code: 'print_agent_refused' },
    })
  }
  const accessToken = await directusAdminToken(event)
  const rows = await directusFetch<{ data: PrintAgentRow[] }>(
    event,
    '/items/event_print_agents',
    {
      accessToken,
      query: {
        filter: {
          event: { _eq: eventId },
          token_hash: { _eq: hashPrintAgentToken(token.trim()) },
          status: { _eq: 'active' },
        },
        fields: 'id,event,label,status,last_seen_at,created_at,retired_at',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as PrintAgentRow[] }))
  const agent = rows.data[0]
  if (!agent) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This print agent is not active for this event',
      data: { code: 'print_agent_refused' },
    })
  }
  return agent
}

export function agentTokenFromHeader(event: H3Event): string {
  const header = String(getHeader(event, 'x-afc-print-agent-token') ?? '').trim()
  if (header) return header
  const authorization = String(getHeader(event, 'authorization') ?? '').trim()
  return authorization.toLowerCase().startsWith('bearer ')
    ? authorization.slice(7).trim()
    : ''
}

export function printJobFields(): string {
  return PRINT_JOB_FIELDS.join(',')
}

export function safeAgent(agent: PrintAgentRow): PrintAgentRow & { online: boolean } {
  const lastSeen = agent.last_seen_at ? new Date(agent.last_seen_at).getTime() : 0
  return {
    ...agent,
    last_seen_at: agent.last_seen_at ?? null,
    created_at: agent.created_at ?? null,
    retired_at: agent.retired_at ?? null,
    online: agent.status === 'active' && Date.now() - lastSeen < 45_000,
  }
}
