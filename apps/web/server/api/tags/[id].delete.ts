import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../utils/portal'

/**
 * DELETE /api/tags/:id — retire a vocabulary tag everywhere.
 *
 * Staff-only (people update). The registry row goes and the tag is stripped
 * from every people.tags array carrying it. Assignments are free text, so
 * nothing else breaks; re-running the 0134 backfill would simply re-add
 * names still in use. Returns how many people rows were cleaned.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'update')

  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A tag id is required' })

  try {
    const accessToken = await directusAdminToken(event)
    const current = await directusFetch<{ data: Array<{ id: string; name: string }> }>(
      event,
      `/items/tags/${id}`,
      { accessToken, query: { fields: 'id,name' } },
    ).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
    const row = current.data?.[0]
    if (!row) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That tag does not exist',
        data: { code: 'tag_not_found' },
      })
    }
    const name = String(row.name)

    await directusFetch(event, `/items/tags/${id}`, { method: 'DELETE', accessToken })

    const people = await directusFetch<{ data: Array<{ id: string; tags: unknown }> }>(
      event,
      '/items/people',
      { accessToken, query: { fields: 'id,tags', limit: -1 } },
    ).catch(() => ({ data: [] as Array<{ id: string; tags: unknown }> }))
    let cleaned = 0
    for (const person of people.data ?? []) {
      const tags = Array.isArray(person.tags)
        ? person.tags.map((value: unknown) => String(value ?? ''))
        : []
      if (!tags.includes(name)) continue
      await directusFetch(event, `/items/people/${person.id}`, {
        method: 'PATCH',
        accessToken,
        body: { tags: tags.filter((tag: string) => tag !== name) },
      })
      cleaned += 1
    }
    return { data: { id: String(row.id), name, cleaned } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'tags', '0134')
  }
})
