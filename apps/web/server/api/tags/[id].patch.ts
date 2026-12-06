import { z } from 'zod'
import { normalizePersonTags } from '@afc/shared'
import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import {
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'

const renameSchema = z.object({ name: z.string().trim().min(1) })

/**
 * PATCH /api/tags/:id — rename a vocabulary tag everywhere.
 *
 * Staff-only (people update). The registry row is renamed and every
 * people.tags array carrying the old spelling is rewritten, so a rename
 * reunites the tag instead of forking it. Returns how many people rows
 * moved. Fails closed on duplicates.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'update')

  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A tag id is required' })

  const parsed = renameSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const [name] = normalizePersonTags(parsed.data.name)
  if (!name) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Give the tag a name',
      data: { code: 'validation_error', fields: { name: 'Type a tag name' } },
    })
  }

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
    const from = String(row.name)
    if (from === name) return { data: { id: String(row.id), name: from, moved: 0 } }

    const clash = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/tags',
      { accessToken, query: { filter: { name: { _eq: name } }, fields: 'id', limit: 1 } },
    )
    if ((clash.data ?? []).length > 0) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Another tag already has that name',
        data: { code: 'tag_exists' },
      })
    }

    await directusFetch(event, `/items/tags/${id}`, {
      method: 'PATCH',
      accessToken,
      body: { name },
    })

    const people = await directusFetch<{ data: Array<{ id: string; tags: unknown }> }>(
      event,
      '/items/people',
      { accessToken, query: { fields: 'id,tags', limit: -1 } },
    ).catch(() => ({ data: [] as Array<{ id: string; tags: unknown }> }))
    let moved = 0
    for (const person of people.data ?? []) {
      const tags = Array.isArray(person.tags)
        ? person.tags.map((value: unknown) => String(value ?? ''))
        : []
      if (!tags.includes(from)) continue
      const next = [...new Set(tags.map((tag: string) => (tag === from ? name : tag)))]
      await directusFetch(event, `/items/people/${person.id}`, {
        method: 'PATCH',
        accessToken,
        body: { tags: next },
      })
      moved += 1
    }
    return { data: { id: String(row.id), name, moved } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'tags', '0134')
  }
})
