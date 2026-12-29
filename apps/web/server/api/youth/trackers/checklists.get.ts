import { checklistProgress } from '@afc/shared'
import { getPortalScope, requireCan } from '../../../utils/portal'
import { youthTrackerRows } from '../../../utils/youth-trackers'
import { syncYouthProfilesFromPeople } from '../../../utils/youth-profile-sync'
import {
  checklistTemplateOrDefault,
  loadChecklistTemplates,
} from '../../../utils/youth-checklists'

/**
 * GET /api/youth/trackers/checklists?branch=&zone=&secondary_class=
 * Candidate checklist tracker: each scoped youth profile with its checklist
 * map and completion progress against the template for its checklist year.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  await syncYouthProfilesFromPeople(event, scope)
  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }
  const [rows, templates] = await Promise.all([
    youthTrackerRows(event, scope, {
      branch: text('branch'),
      zone: text('zone'),
      secondary_class: text('secondary_class'),
    }),
    loadChecklistTemplates(event),
  ])
  const data = rows.map((row) => {
    const checklist =
      row.checklist && typeof row.checklist === 'object'
        ? (row.checklist as Record<string, boolean>)
        : {}
    const year = Number(row.checklist_year ?? 2026)
    const groups = checklistTemplateOrDefault(templates, year)
    return {
      ...row,
      checklist_year: year,
      checklist,
      progress: checklistProgress(checklist, groups),
    }
  })
  return {
    data,
    meta: {
      total: data.length,
      custom_template_years: [...templates.keys()].sort((a, b) => b - a),
    },
  }
})
