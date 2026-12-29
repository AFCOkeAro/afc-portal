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
import { syncPastorMinistryLeader } from '../../utils/ministry-leader-sync'

/**
 * PATCH /api/branches/:id — edit branch details (pastor/acting flag, name,
 * type, address/contact and year founded) from the hierarchy profile.
 */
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
  if (Object.values(form).every((value) => value === undefined)) {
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
    if (form.name !== undefined) patch.name = form.name
    if (form.branch_type !== undefined) patch.branch_type = form.branch_type
    if (form.type_label !== undefined) patch.type_label = form.type_label
    if (form.address !== undefined) {
      patch.address = form.address === null || form.address === '' ? null : form.address
    }
    if (form.city !== undefined) {
      patch.city = form.city === null || form.city === '' ? null : form.city
    }
    if (form.state !== undefined) {
      patch.state = form.state === null || form.state === '' ? null : form.state
    }
    if (form.phone !== undefined) {
      patch.phone = form.phone === null || form.phone === '' ? null : form.phone
    }
    if (form.email !== undefined) {
      patch.email = form.email === null || form.email === '' ? null : form.email
    }
    if (form.year_founded !== undefined) patch.year_founded = form.year_founded
    if (form.prayer_room_time_1 !== undefined) {
      patch.prayer_room_time_1 = form.prayer_room_time_1
    }
    if (form.prayer_room_time_2 !== undefined) {
      patch.prayer_room_time_2 = form.prayer_room_time_2
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'branches',
      id,
      patch,
    )
    if (form.pastor !== undefined) {
      await syncPastorMinistryLeader(
        event,
        scope,
        'branch',
        id,
        (updated.pastor as string | null) ?? null,
      ).catch(() => {})
    }
    return {
      data: {
        ...updated,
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
