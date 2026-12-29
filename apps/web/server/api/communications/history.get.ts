import type { Communication, CommunicationRecipient } from '@afc/shared'
import {
  branchNames,
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  stripHiddenMany,
  visibleFields,
} from '../../utils/portal'

/**
 * Per-recipient communication history (comms history UI).
 *
 * One row per send: date/time, recipient, platform/channel, status, delivery
 * and open timestamps, and the failure reason. Context (campaign name, event
 * title, source) is joined per communication. Internals (contact_value,
 * error_detail, provider_message_id) are stripped for roles without the
 * recipient grant, exactly like the detail route — a caller without the
 * grant sees redacted rows, never a partial leak (data-model-v4 §5.1).
 * Read-only: this slice enables no send path.
 */

const RECIPIENT_FIELDS = [
  'id',
  'communication',
  'contact_value',
  'contact_hash',
  'channel',
  'consent_basis',
  'message_rendered',
  'status',
  'exclusion_reason',
  'provider_message_id',
  'error_detail',
  'sent_at',
  'delivered_at',
  'read_at',
  'created_at',
]

const CHANNELS = ['whatsapp', 'sms', 'email']
const STATUSES = ['queued', 'sent', 'delivered', 'read', 'failed', 'excluded']

export interface HistoryRow extends CommunicationRecipient {
  communication_source: string | null
  campaign_name: string | null
  event_title: string | null
  branch_name: string | null
  /** Template text for message keys, when the reader may see templates. */
  template_body: string | null
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'communications', 'read')

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25))
  const channel =
    typeof query.channel === 'string' && CHANNELS.includes(query.channel)
      ? query.channel
      : undefined
  const status =
    typeof query.status === 'string' && STATUSES.includes(query.status)
      ? query.status
      : undefined
  const from = typeof query.from === 'string' && query.from ? query.from : undefined
  const to = typeof query.to === 'string' && query.to ? query.to : undefined
  const campaign =
    typeof query.campaign === 'string' && query.campaign ? query.campaign : undefined
  const eventId = typeof query.event === 'string' && query.event ? query.event : undefined
  // Contact search only when the grant exposes contact_value; otherwise the
  // filter is ignored rather than leaking through an existence oracle.
  const canSeeContact = visibleFields(scope, 'communication_recipients', [
    'contact_value',
  ]).includes('contact_value')
  const search =
    canSeeContact && typeof query.search === 'string' && query.search.trim() !== ''
      ? query.search.trim()
      : undefined

  // Campaign and event live on the header, not the row: resolve matching
  // header ids first, then constrain recipients to them. A campaign or
  // event with no sends returns an empty page rather than every row.
  let headerCommunications: string[] | null = null
  const headerFilter = mergeFilters(
    campaign ? { campaign: { _eq: campaign } } : undefined,
    eventId ? { event: { _eq: eventId } } : undefined,
  )
  if (campaign || eventId) {
    const headersForFilter = await listItems<{ id: string }>(
      event,
      scope,
      'communications',
      {
        filter: mergeFilters(headerFilter, scopeFilter(scope)),
        fields: ['id'],
        limit: -1,
      },
    )
    headerCommunications = headersForFilter.data.map((row) => String(row.id))
    if (headerCommunications.length === 0) {
      return { data: [], meta: { total: 0, page, limit } }
    }
  }

  const result = await listItems<CommunicationRecipient>(
    event,
    scope,
    'communication_recipients',
    {
      filter: mergeFilters(
        channel ? { channel: { _eq: channel } } : undefined,
        status ? { status: { _eq: status } } : undefined,
        from ? { created_at: { _gte: from } } : undefined,
        to ? { created_at: { _lte: to } } : undefined,
        search ? { contact_value: { _contains: search } } : undefined,
        headerCommunications
          ? { communication: { _in: headerCommunications } }
          : undefined,
        scopeFilter(scope),
      ),
      fields: visibleFields(scope, 'communication_recipients', RECIPIENT_FIELDS),
      sort: '-created_at',
      page,
      limit,
    },
  )
  const stripped = stripHiddenMany(
    scope,
    'communication_recipients',
    result.data as unknown as Record<string, unknown>[],
  )

  const names = await branchNames(event, scope)
  const communicationIds = [
    ...new Set(
      stripped
        .map((row) => String((row as { communication?: unknown }).communication ?? ''))
        .filter(Boolean),
    ),
  ]
  const headers = new Map<string, Communication>()
  const campaignIds = new Set<string>()
  const inviteIds = new Set<string>()
  if (communicationIds.length > 0) {
    const headerRows = await listItems<Communication>(event, scope, 'communications', {
      filter: { id: { _in: communicationIds } },
      fields: visibleFields(scope, 'communications', [
        'id',
        'source_kind',
        'campaign',
        'event_invite',
        'status',
        'branch',
        'created_at',
      ]),
      limit: -1,
    })
    for (const header of headerRows.data) {
      headers.set(String(header.id), header)
      if (header.campaign) campaignIds.add(String(header.campaign))
      if (header.event_invite) inviteIds.add(String(header.event_invite))
    }
  }
  const campaignNames = new Map<string, string>()
  if (campaignIds.size > 0 && can(scope, 'campaigns', 'read')) {
    const campaigns = await listItems<{ id: string; name: string | null }>(
      event,
      scope,
      'campaigns',
      {
        filter: { id: { _in: [...campaignIds] } },
        fields: ['id', 'name'],
        limit: -1,
      },
    ).catch(() => ({ data: [] as Array<{ id: string; name: string | null }> }))
    for (const campaign of campaigns.data ?? []) {
      campaignNames.set(String(campaign.id), String(campaign.name ?? ''))
    }
  }
  const inviteEventIds = new Map<string, string>()
  if (inviteIds.size > 0 && can(scope, 'event_invites', 'read')) {
    const invites = await listItems<{ id: string; event: string | null }>(
      event,
      scope,
      'event_invites',
      {
        filter: { id: { _in: [...inviteIds] } },
        fields: ['id', 'event'],
        limit: -1,
      },
    ).catch(() => ({ data: [] as Array<{ id: string; event: string | null }> }))
    for (const invite of invites.data ?? []) {
      if (invite.event) inviteEventIds.set(String(invite.id), String(invite.event))
    }
  }
  const eventTitles = new Map<string, string>()
  if (inviteEventIds.size > 0 && can(scope, 'events', 'read')) {
    const events = await listItems<{ id: string; title: string | null }>(
      event,
      scope,
      'events',
      {
        filter: { id: { _in: [...new Set(inviteEventIds.values())] } },
        fields: ['id', 'title'],
        limit: -1,
      },
    ).catch(() => ({ data: [] as Array<{ id: string; title: string | null }> }))
    for (const row of events.data ?? []) {
      eventTitles.set(String(row.id), String(row.title ?? ''))
    }
  }

  // Template text behind each message key, so the UI can show what a
  // row actually said without re-sending anything. Best-effort and gated
  // on the template read grant like the campaign/event lookups above.
  const templateKeys = [
    ...new Set(
      stripped
        .map((row) =>
          String((row as unknown as CommunicationRecipient).message_rendered ?? ''),
        )
        .filter((key) => key !== ''),
    ),
  ]
  const templateBodies = new Map<string, string>()
  if (templateKeys.length > 0 && can(scope, 'message_templates', 'read')) {
    const templates = await listItems<{ key: string | null; body: string | null }>(
      event,
      scope,
      'message_templates',
      {
        filter: { key: { _in: templateKeys } },
        fields: ['key', 'body'],
        limit: -1,
      },
    ).catch(() => ({ data: [] as Array<{ key: string | null; body: string | null }> }))
    for (const template of templates.data ?? []) {
      if (template.key)
        templateBodies.set(String(template.key), String(template.body ?? ''))
    }
  }

  const rows: HistoryRow[] = stripped.map((recipient) => {
    const row = recipient as unknown as CommunicationRecipient
    const header = headers.get(String(row.communication))
    const campaignName = header?.campaign
      ? (campaignNames.get(String(header.campaign)) ?? null)
      : null
    const inviteEvent = header?.event_invite
      ? (inviteEventIds.get(String(header.event_invite)) ?? null)
      : null
    return {
      ...row,
      id: String(row.id),
      communication_source: header ? String(header.source_kind ?? '') : null,
      campaign_name: campaignName,
      event_title: inviteEvent ? (eventTitles.get(inviteEvent) ?? null) : null,
      branch_name: header?.branch ? (names.get(String(header.branch)) ?? null) : null,
      template_body:
        row.message_rendered != null
          ? (templateBodies.get(String(row.message_rendered)) ?? null)
          : null,
    }
  })

  return { data: rows, meta: result.meta }
})
