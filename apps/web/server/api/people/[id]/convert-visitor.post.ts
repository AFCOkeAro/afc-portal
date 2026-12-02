import { defineEventHandler } from 'h3'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  updateItem,
} from '../../../utils/portal'

/**
 * Convert a visitor record to a member (AFC-1355).
 *
 * The public form offers "visitor" for someone from another area. Staff can
 * correct a person who chose visitor to skip the fuller membership path at
 * check-in. The event registrations are linked by person id, so their visitor
 * tag clears automatically on the next read.
 *
 * People:update is the authority (the Registration Assistant does not hold
 * it); the row must be inside the caller's scope.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'update')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A person id is required' })

  await findScopedItem(event, scope, 'people', id, { fields: ['id'] })

  const updated = await updateItem<Record<string, unknown>>(event, scope, 'people', id, {
    person_type: 'member',
    membership_status: 'member',
    member_origin: 'member',
  })
  return { data: { ...updated, id: String(updated.id) } }
})
