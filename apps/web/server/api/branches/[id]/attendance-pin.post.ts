import { z } from 'zod'
import {
  generateAttendancePin,
  hashAttendancePin,
} from '../../../utils/attendance-weekly'
import {
  getPortalScope,
  requireCan,
  resolveBranch,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const schema = z.object({
  /** Omit to generate a one-time shareable code (returned once, hashed at rest). */
  pin: z
    .string()
    .trim()
    .min(4, 'PIN must be at least 4 characters')
    .max(32, 'PIN must be at most 32 characters')
    .optional(),
})

/**
 * POST /api/branches/:id/attendance-pin — set (or generate) the standing
 * branch PIN ushers use for the weekly attendance sheet. Generated codes
 * are returned once to the admin so they can be shared with ushers.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'update')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A branch id is required' })
  resolveBranch(scope, id)

  const parsed = schema.safeParse((await readBody(event).catch(() => ({}))) ?? {})
  if (!parsed.success) throwValidation(parsed.error)
  const generated = parsed.data.pin ? null : generateAttendancePin()
  const pin = parsed.data.pin ?? generated!

  try {
    await updateItem(event, scope, 'branches', id, {
      attendance_pin_hash: hashAttendancePin(pin),
    })
    return {
      data: { branch: id, pinSet: true, ...(generated ? { pin: generated } : {}) },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'branch_store', '0152')
  }
})
