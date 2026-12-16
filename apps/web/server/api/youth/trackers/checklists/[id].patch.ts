import { z } from 'zod'
import { CANDIDATE_CHECKLIST_KEYS, checklistProgress } from '@afc/shared'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'
import { youthScopeFilter } from '../../../../utils/youth-feed'

const schema = z.object({
  checklist: z.record(z.string(), z.boolean()),
})

/**
 * PATCH /api/youth/trackers/checklists/:id — toggle checklist items for one
 * youth candidate. Unknown keys are dropped; the stored map keeps only the
 * checked keys. Audited in youth_profile_events.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const allowed = new Set(CANDIDATE_CHECKLIST_KEYS)
  const checklist: Record<string, boolean> = {}
  for (const key of Object.keys(parsed.data.checklist)) {
    if (allowed.has(key) && parsed.data.checklist[key] === true) {
      checklist[key] = true
    }
  }
  await findScopedItem(event, scope, 'youth_profiles', id, {
    fields: ['id'],
    scope: await youthScopeFilter(event, scope, { branch: null, zone: null }),
  })
  const now = new Date().toISOString()
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'youth_profiles',
    id,
    { checklist, updated_at: now },
  )
  await createItem(event, scope, 'youth_profile_events', {
    profile: id,
    event_type: 'updated',
    detail: 'Candidate checklist updated',
    actor_user: scope.session.user.id,
  })
  return {
    data: {
      ...updated,
      id,
      checklist,
      progress: checklistProgress(checklist),
    },
  }
})
