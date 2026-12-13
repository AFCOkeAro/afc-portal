import { z } from 'zod'
import { hashAttendancePin } from '../../../utils/attendance-weekly'
import {
  getPortalScope,
  requireCan,
  resolveBranch,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const schema = z.object({
  pin: z
    .string()
    .trim()
    .min(4, 'PIN must be at least 4 characters')
    .max(32, 'PIN must be at most 32 characters'),
})

/**
 * POST /api/branches/:id/attendance-pin — set the standing branch PIN
 * ushers use for the weekly attendance sheet (scrypt hash at rest).
 * Branch admins manage their own branch; area staff any branch.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'update')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A branch id is required' })
  resolveBranch(scope, id)

  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)

  try {
    await updateItem(event, scope, 'branches', id, {
      attendance_pin_hash: hashAttendancePin(parsed.data.pin),
    })
    return { data: { branch: id, pinSet: true } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'branch_store', '0152')
  }
})
