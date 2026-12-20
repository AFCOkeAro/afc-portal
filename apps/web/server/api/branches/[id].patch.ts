import { branchLeadershipPatchSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  resolveBranch,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'

/** PATCH /api/branches/:id — assign or clear the Branch Pastor (and acting flag). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'update')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A branch id is required' })
  resolveBranch(scope, id)

  const parsed = branchLeadershipPatchSchema.safeParse(
    await readBody(event).catch(() => ({})),
  )
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.pastor === undefined && form.pastor_acting === undefined) {
    throw createError({ statusCode: 400, statusMessage: 'Nothing to update' })
  }

  try {
    const existing = await listItems<{
      id: string
      pastor?: string | null
      pastor_acting?: boolean | null
    }>(event, scope, 'branches', {
      filter: { id: { _eq: id } },
      fields: ['id', 'pastor', 'pastor_acting'],
      limit: 1,
    })
    const row = existing.data[0]
    if (!row) {
      throw createError({ statusCode: 404, statusMessage: 'Branch not found' })
    }
    if (form.pastor) {
      await findScopedItem(event, scope, 'people', form.pastor, { fields: ['id'] })
    }
    const patch: Record<string, unknown> = {}
    if (form.pastor !== undefined) {
      patch.pastor = form.pastor
      if (form.pastor === null) patch.pastor_acting = false
    }
    if (form.pastor_acting !== undefined) {
      const hasPastor = (form.pastor ?? row.pastor ?? null) !== null
      patch.pastor_acting = hasPastor ? form.pastor_acting : false
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'branches',
      id,
      patch,
    )
    return {
      data: {
        id,
        pastor: (updated.pastor as string | null) ?? null,
        pastor_acting: updated.pastor_acting === true,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'branch_store', '0002')
  }
})
