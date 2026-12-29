import { leadershipPositionCreateSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'

function keyFromName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  return slug || `role_${Date.now().toString(36)}`
}

/** POST /api/leadership/positions — add a configurable leadership role (0238). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leadership_positions', 'create')

  const parsed = leadershipPositionCreateSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const key = (form.key ?? keyFromName(form.name)).toLowerCase()
  if (!/^[a-z0-9][a-z0-9_]*$/.test(key)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Role key uses lowercase letters, digits and underscores',
      data: { code: 'validation_error', fields: { key: 'Invalid role key' } },
    })
  }

  try {
    const existing = await listItems<{ id: string }>(
      event,
      scope,
      'leadership_positions',
      {
        filter: { key: { _eq: key } },
        fields: ['id'],
        limit: 1,
      },
    )
    if (existing.data[0]) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That role key is already in use',
        data: { code: 'conflict', fields: { key: 'Pick a unique role key' } },
      })
    }
    const all = await listItems<{ sort_order?: number | null }>(
      event,
      scope,
      'leadership_positions',
      { fields: ['sort_order'], limit: -1 },
    ).catch(() => ({ data: [] as Array<{ sort_order?: number | null }> }))
    const nextSort =
      form.sort_order ??
      Math.max(0, ...all.data.map((row) => Number(row.sort_order ?? 0))) + 10
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'leadership_positions',
      {
        key,
        name: form.name,
        notes: form.notes ?? null,
        sort_order: nextSort,
        is_active: true,
      },
    )
    return {
      data: {
        id: String(created.id),
        key,
        name: form.name,
        notes: form.notes ?? null,
        sort_order: nextSort,
        is_active: true,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'leadership_store', '0146')
  }
})
