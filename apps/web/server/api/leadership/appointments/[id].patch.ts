import { z } from 'zod'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * PATCH /api/leadership/appointments/:id — end an appointment (or mark it
 * current again). Status-only transition, audited by updated_at.
 */
const schema = z.object({
  status: z.enum(['current', 'ended']),
})

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leadership_appointments', 'update')

  const id = String(getRouterParam(event, 'id'))
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  try {
    const row = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'leadership_appointments',
      id,
      { fields: ['id', 'scope_type', 'branch', 'zone', 'area'] },
    )
    const scopeType = String(row.scope_type)
    if (scopeType === 'branch') {
      await findScopedItem(event, scope, 'branches', String(row.branch), {
        fields: ['id'],
        scope: scopeFilter(scope),
      })
    }
    const now = new Date().toISOString()
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'leadership_appointments',
      id,
      {
        status: form.status,
        ...(form.status === 'ended' ? { ended_at: now.slice(0, 10) } : {}),
        updated_at: now,
      },
    )
    return { data: updated }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'leadership_store', '0146')
  }
})
