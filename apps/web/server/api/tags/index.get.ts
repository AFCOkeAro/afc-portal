import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan } from '../../utils/portal'

interface TagRow {
  id: string
  name: string
  created_at: string
}

/**
 * GET /api/tags — the governed tag vocabulary with usage counts.
 *
 * Staff-only (people read). Counts come from a single batched people read
 * (id + tags) tallied server-side; the table stays small and the read is
 * one round trip. The registry itself is read with the server token (the
 * pattern used for device and junction reads): the portal gate above is the
 * authorisation, the token is just transport.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'read')

  const accessToken = await directusAdminToken(event)
  const [tags, people] = await Promise.all([
    directusFetch<{ data: TagRow[] }>(event, '/items/tags', {
      accessToken,
      query: { fields: 'id,name,created_at', sort: 'name', limit: -1 },
    }).catch(() => ({ data: [] as TagRow[] })),
    directusFetch<{ data: Array<{ tags: unknown }> }>(event, '/items/people', {
      accessToken,
      query: { fields: 'tags', limit: -1 },
    }).catch(() => ({ data: [] as Array<{ tags: unknown }> })),
  ])

  const usage = new Map<string, number>()
  for (const row of (people.data ?? []) as Array<{ tags?: unknown }>) {
    const list = Array.isArray(row.tags) ? row.tags : []
    for (const raw of list) {
      const tag = String(raw ?? '')
        .trim()
        .toLowerCase()
      if (!tag) continue
      usage.set(tag, (usage.get(tag) ?? 0) + 1)
    }
  }

  return {
    data: (tags.data ?? []).map((row: TagRow) => ({
      id: String(row.id),
      name: String(row.name),
      created_at: row.created_at ?? null,
      in_use: usage.get(String(row.name)) ?? 0,
    })),
  }
})
