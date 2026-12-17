import { z } from 'zod'
import { checklistProgress } from '@afc/shared'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'
import { youthScopeFilter } from '../../../../utils/youth-feed'
import {
  archiveChecklistYear,
  checklistTemplateOrDefault,
  loadChecklistTemplates,
} from '../../../../utils/youth-checklists'

const schema = z.object({
  checklist: z.record(z.string(), z.boolean()).optional(),
  year: z.number().int().min(2000).max(2100).optional(),
  reset: z.boolean().optional(),
})

/**
 * PATCH /api/youth/trackers/checklists/:id — toggle checklist items for one
 * youth candidate, switch checklist year, or reset for a new admission year.
 * Unknown keys are dropped; the stored map keeps only checked keys. Resetting
 * archives the old checklist in youth_checklist_history. Audited in
 * youth_profile_events.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const existing = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'youth_profiles',
    id,
    {
      fields: ['id', 'checklist', 'checklist_year'],
      scope: await youthScopeFilter(event, scope, { branch: null, zone: null }),
    },
  )
  const currentYear = Number(existing.checklist_year ?? 2026)
  const currentChecklist =
    existing.checklist && typeof existing.checklist === 'object'
      ? (existing.checklist as Record<string, boolean>)
      : {}
  const targetYear = form.year ?? currentYear
  const shouldReset = form.reset === true || targetYear !== currentYear

  const nextYear = targetYear
  let checklist: Record<string, boolean> = currentChecklist

  if (shouldReset) {
    await archiveChecklistYear(event, id, currentYear, currentChecklist)
    checklist = {}
  }

  const templates = await loadChecklistTemplates(event)
  const groups = checklistTemplateOrDefault(templates, nextYear)
  const allowed = new Set(groups.flatMap((group) => group.items.map((item) => item.key)))

  if (form.checklist !== undefined) {
    checklist = {}
    for (const key of Object.keys(form.checklist)) {
      if (allowed.has(key) && form.checklist[key] === true) checklist[key] = true
    }
  }

  const now = new Date().toISOString()
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'youth_profiles',
    id,
    { checklist, checklist_year: nextYear, updated_at: now },
  )
  await createItem(event, scope, 'youth_profile_events', {
    profile: id,
    event_type: 'updated',
    detail: shouldReset
      ? `Candidate checklist reset for ${nextYear}`
      : 'Candidate checklist updated',
    actor_user: scope.session.user.id,
  })
  return {
    data: {
      ...updated,
      id,
      checklist,
      checklist_year: nextYear,
      progress: checklistProgress(checklist, groups),
    },
  }
})
