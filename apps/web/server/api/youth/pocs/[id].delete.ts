import {
  deleteItem,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../utils/portal'
import { youthScopeFilter } from '../../../utils/youth-feed'

/** DELETE /api/youth/pocs/:id — remove a POC within scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_pocs', 'delete')
  const id = String(getRouterParam(event, 'id') ?? '')
  await findScopedItem(event, scope, 'youth_pocs', id, {
    fields: ['id'],
    scope: await youthScopeFilter(event, scope, { branch: null, zone: null }),
  })
  await deleteItem(event, scope, 'youth_pocs', id)
  return { data: { id, deleted: true } }
})
