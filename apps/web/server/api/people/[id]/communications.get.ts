import {
  assertUuidParam,
  findScopedItem,
  getPortalScope,
  requireCan,
  scopeFilter,
} from '../../../utils/portal'

/**
 * GET /api/people/:id/communications — comms history for one person.
 *
 * Joins communication_recipients on the person's own contacts (email/phone
 * as stored — no hash scheme invented here) and returns the parent
 * communications newest-first. Read-gated on communications:read AND the
 * person in scope; returns rows the caller may see through the same field
 * visibility the history route enforces (never raw contact values unless
 * granted). Cap 50: a full export lives on the history page.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'communications', 'read')
  const id = assertUuidParam(getRouterParam(event, 'id'), 'person', 'invalid_person_id')

  const person = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'people',
    id,
    {
      fields: ['id', 'email', 'phone'],
      scope: scopeFilter(scope),
    },
  )
  if (!person) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Person not found',
      data: { code: 'person_not_found' },
    })
  }

  const contacts = [
    String(person.email ?? '')
      .trim()
      .toLowerCase(),
    String(person.phone ?? '').trim(),
  ].filter(Boolean)
  if (contacts.length === 0) return { data: [] }

  const { directusFetch } = await import('../../../utils/directus')
  const recipients = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/communication_recipients',
    {
      accessToken: String(useRuntimeConfig(event).directusServerToken ?? ''),
      query: {
        filter: {
          _or: [
            { contact_value: { _in: contacts } },
            { contact_hash: { _in: contacts } },
          ],
        },
        fields: 'communication,status,sent_at,channel',
        sort: '-sent_at',
        limit: 50,
      },
    },
  ).catch(() => null)
  const rows = recipients?.data ?? []
  if (rows.length === 0) return { data: [] }

  const commIds = [
    ...new Set(rows.map((row) => String(row.communication)).filter(Boolean)),
  ]
  const comms = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/communications',
    {
      accessToken: String(useRuntimeConfig(event).directusServerToken ?? ''),
      query: {
        filter: { id: { _in: commIds } },
        fields: 'id,source_kind,status,created_at',
        limit: 50,
      },
    },
  ).catch(() => null)
  const byId = new Map((comms?.data ?? []).map((row) => [String(row.id), row]))

  return {
    data: rows.map((row) => {
      const header = byId.get(String(row.communication)) ?? {}
      return {
        id: String(row.communication ?? ''),
        channel: String(row.channel ?? ''),
        status: String(row.status ?? ''),
        sent_at: (row.sent_at as string | null) ?? null,
        source_kind: String(header.source_kind ?? 'manual'),
        created_at: (header.created_at as string | null) ?? null,
      }
    }),
  }
})
