import { z } from 'zod'
import {
  generateAttendancePin,
  hashAttendancePin,
} from '../../../utils/attendance-weekly'
import {
  getPortalScope,
  requireCan,
  scopeZoneIds,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const schema = z.object({
  pin: z
    .string()
    .trim()
    .min(4, 'PIN must be at least 4 characters')
    .max(32, 'PIN must be at most 32 characters')
    .optional(),
})

/**
 * POST /api/zones/:id/attendance-pin — set (or generate) the standing
 * zone code. A zone PIN records for one home branch inside the zone and
 * views (read-only) every branch the zone coordinates.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'zones', 'update')

  const id = getRouterParam(event, 'id')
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

  const parsed = schema.safeParse((await readBody(event).catch(() => ({}))) ?? {})
  if (!parsed.success) throwValidation(parsed.error)
  const generated = parsed.data.pin ? null : generateAttendancePin()
  const pin = parsed.data.pin ?? generated!

  try {
    await updateItem(event, scope, 'zones', id, {
      attendance_pin_hash: hashAttendancePin(pin),
    })
    return { data: { zone: id, pinSet: true, ...(generated ? { pin: generated } : {}) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'zone_store', '0160')
  }
})
