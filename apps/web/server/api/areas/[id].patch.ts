import { areaLeadershipPatchSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import { syncPastorMinistryLeader } from '../../utils/ministry-leader-sync'

/** PATCH /api/areas/:id — assign or clear the Area Overseer (and acting flag). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'areas', 'update')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'An area id is required' })

  const parsed = areaLeadershipPatchSchema.safeParse(
    await readBody(event).catch(() => ({})),
  )
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.overseer === undefined && form.overseer_acting === undefined) {
    throw createError({ statusCode: 400, statusMessage: 'Nothing to update' })
  }

  try {
    const existing = await listItems<{
      id: string
      overseer?: string | null
      overseer_acting?: boolean | null
    }>(event, scope, 'areas', {
      filter: { id: { _eq: id } },
      fields: ['id', 'overseer', 'overseer_acting'],
      limit: 1,
    })
    const row = existing.data[0]
    if (!row) {
      throw createError({ statusCode: 404, statusMessage: 'Area not found' })
    }
    if (form.overseer) {
      await findScopedItem(event, scope, 'people', form.overseer, { fields: ['id'] })
    }
    const patch: Record<string, unknown> = {}
    if (form.overseer !== undefined) {
      patch.overseer = form.overseer
      if (form.overseer === null) patch.overseer_acting = false
    }
    if (form.overseer_acting !== undefined) {
      const hasLeader = (form.overseer ?? row.overseer ?? null) !== null
      patch.overseer_acting = hasLeader ? form.overseer_acting : false
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'areas',
      id,
      patch,
    )
    if (form.overseer !== undefined) {
      await syncPastorMinistryLeader(
        event,
        scope,
        'area',
        id,
        (updated.overseer as string | null) ?? null,
      ).catch(() => {})
    }
    return {
      data: {
        id,
        overseer: (updated.overseer as string | null) ?? null,
        overseer_acting: updated.overseer_acting === true,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'area_store', '0002')
  }
})
