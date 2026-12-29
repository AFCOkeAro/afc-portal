import {
  getPortalScope,
  findScopedItem,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'
import { z } from 'zod'

const blessingCount = z.number().int().min(0).max(100_000).nullable().optional()

const bodySchema = z.object({
  salvation: blessingCount,
  sanctification: blessingCount,
  baptism_holy_ghost: blessingCount,
  healing: blessingCount,
  reanointing: blessingCount,
  other_count: blessingCount,
})

/**
 * PATCH /api/attendance/sheets/:id/blessings — previous-edit form for adding or
 * correcting blessings on a saved attendance sheet. Attendance capture itself
 * records attendance only; blessings are edited here / from reports.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sheets', 'update')
  const id = String(getRouterParam(event, 'id') ?? '').trim()
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A sheet id is required' })
  }
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  await findScopedItem(event, scope, 'attendance_sheets', id, {
    fields: ['id', 'branch', 'kind', 'service_date'],
  })
  const body = parsed.data
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'attendance_sheets',
    id,
    {
      ...body,
      blessings_updated_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  )
  return { data: updated }
})
