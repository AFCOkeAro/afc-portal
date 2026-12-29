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

const createSchema = z.object({ name: z.string().trim().min(1) })

/**
 * POST /api/tags — register a vocabulary tag.
 *
 * Staff-only (people update: curation). Names normalise through the same
 * single authority as people.tags writes (lowercase, trim, length cap), so
 * the registry and the assignments can never disagree on spelling.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'update')

  const parsed = createSchema.safeParse(await readBody(event))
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
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/tags',
      { accessToken, query: { filter: { name: { _eq: name } }, fields: 'id', limit: 1 } },
    )
    if ((existing.data ?? []).length > 0) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That tag already exists',
        data: { code: 'tag_exists' },
      })
    }
    const created = await directusFetch<{ data: { id: string; name: string } }>(
      event,
      '/items/tags',
      { method: 'POST', accessToken, body: { name } },
    )
    return { data: { id: String(created.data.id), name: created.data.name } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'tags', '0134')
  }
})
