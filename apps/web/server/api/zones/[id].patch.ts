import { zoneLeadershipPatchSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  scopeZoneIds,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import { syncPastorMinistryLeader } from '../../utils/ministry-leader-sync'

/** PATCH /api/zones/:id — assign or clear the Zonal Pastor/Leader (and acting flag). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'zones', 'update')

  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'A zone id is required' })
  if (!scope.isArea) {
    const zones = await scopeZoneIds(event, scope)
    if (!zones.includes(id)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That zone is outside your scope',
        data: { code: 'zone_out_of_scope' },
      })
    }
  }

  const parsed = zoneLeadershipPatchSchema.safeParse(
    await readBody(event).catch(() => ({})),
  )
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.leader === undefined && form.leader_acting === undefined) {
    throw createError({ statusCode: 400, statusMessage: 'Nothing to update' })
  }

  try {
    const existing = await listItems<{
      id: string
      leader?: string | null
      leader_acting?: boolean | null
    }>(event, scope, 'zones', {
      filter: { id: { _eq: id } },
      fields: ['id', 'leader', 'leader_acting'],
      limit: 1,
    })
    const row = existing.data[0]
    if (!row) {
      throw createError({ statusCode: 404, statusMessage: 'Zone not found' })
    }
    if (form.leader) {
      await findScopedItem(event, scope, 'people', form.leader, { fields: ['id'] })
    }
    const patch: Record<string, unknown> = {}
    if (form.leader !== undefined) {
      patch.leader = form.leader
      if (form.leader === null) patch.leader_acting = false
    }
    if (form.leader_acting !== undefined) {
      const hasLeader = (form.leader ?? row.leader ?? null) !== null
      patch.leader_acting = hasLeader ? form.leader_acting : false
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'zones',
      id,
      patch,
    )
    if (form.leader !== undefined) {
      await syncPastorMinistryLeader(
        event,
        scope,
        'zone',
        id,
        (updated.leader as string | null) ?? null,
      ).catch(() => {})
    }
    return {
      data: {
        id,
        leader: (updated.leader as string | null) ?? null,
        leader_acting: updated.leader_acting === true,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'zone_store', '0002')
  }
})
