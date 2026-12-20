import { leadershipPositionPatchSchema } from '@afc/shared'
import {
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/** PATCH /api/leadership/positions/:id — rename, reorder or retire a role. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leadership_positions', 'update')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A role id is required' })
  }
  const parsed = leadershipPositionPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (
    form.name === undefined &&
    form.notes === undefined &&
    form.sort_order === undefined &&
    form.is_active === undefined
  ) {
    throw createError({ statusCode: 400, statusMessage: 'Nothing to update' })
  }

  try {
    const existing = await listItems<Record<string, unknown>>(
      event,
      scope,
      'leadership_positions',
      {
        filter: { id: { _eq: id } },
        fields: ['id', 'key', 'name', 'notes', 'sort_order', 'is_active'],
        limit: 1,
      },
    )
    if (!existing.data[0]) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Leadership role not found',
        data: { code: 'not_found' },
      })
    }
    const patch: Record<string, unknown> = {}
    if (form.name !== undefined) patch.name = form.name
    if (form.notes !== undefined) patch.notes = form.notes
    if (form.sort_order !== undefined) patch.sort_order = form.sort_order
    if (form.is_active !== undefined) patch.is_active = form.is_active
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'leadership_positions',
      id,
      patch,
    )
    return {
      data: {
        id: String(updated.id ?? id),
        key: String(updated.key ?? existing.data[0].key ?? ''),
        name: String(updated.name ?? existing.data[0].name ?? ''),
        notes: (updated.notes as string | null) ?? null,
        sort_order: Number(updated.sort_order ?? existing.data[0].sort_order ?? 0),
        is_active: updated.is_active !== false,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'leadership_store', '0146')
  }
})
