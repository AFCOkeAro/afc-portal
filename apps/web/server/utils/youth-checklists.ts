import type { H3Event } from 'h3'
import {
  CANDIDATE_CHECKLIST,
  defaultChecklistGroups,
  type ChecklistGroup,
} from '@afc/shared'
import { directusFetch } from './directus'
import { initiativeToken } from './youth-initiatives'

interface TemplateRow {
  year?: number | string | null
  groups?: unknown
}

function normalizeGroups(raw: unknown): ChecklistGroup[] | null {
  if (!Array.isArray(raw)) return null
  const groups: ChecklistGroup[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const group = entry as Record<string, unknown>
    const key = String(group.key ?? '').trim()
    const title = String(group.title ?? '').trim()
    if (!key || !title) continue
    const items: Array<{ key: string; label: string }> = []
    for (const item of Array.isArray(group.items) ? group.items : []) {
      if (!item || typeof item !== 'object') continue
      const row = item as Record<string, unknown>
      const itemKey = String(row.key ?? '').trim()
      const label = String(row.label ?? '').trim()
      if (!itemKey || !label) continue
      items.push({ key: itemKey, label })
    }
    if (items.length > 0) groups.push({ key, title, items })
  }
  return groups.length > 0 ? groups : null
}

/** Load custom yearly templates keyed by year. Missing years fall back to the default. */
export async function loadChecklistTemplates(
  event: H3Event,
): Promise<Map<number, ChecklistGroup[]>> {
  const map = new Map<number, ChecklistGroup[]>()
  try {
    const token = await initiativeToken(event)
    const res = await directusFetch<{ data: TemplateRow[] }>(
      event,
      '/items/youth_checklist_templates',
      {
        accessToken: token,
        query: { fields: 'year,groups', limit: -1 },
      },
    )
    for (const row of res.data ?? []) {
      const year = Number(row.year)
      const groups = normalizeGroups(row.groups)
      if (Number.isInteger(year) && groups) map.set(year, groups)
    }
  } catch {
    // Table may not exist before migration 0200; fall back to default template.
  }
  return map
}

export async function getChecklistTemplate(
  event: H3Event,
  year: number,
): Promise<{ groups: ChecklistGroup[]; custom: boolean }> {
  const templates = await loadChecklistTemplates(event)
  const custom = templates.get(year) ?? templates.get(0)
  return custom
    ? { groups: custom, custom: true }
    : { groups: defaultChecklistGroups(), custom: false }
}

export async function saveChecklistTemplate(
  event: H3Event,
  year: number,
  groups: ChecklistGroup[],
  userId: string | null,
): Promise<ChecklistGroup[]> {
  const token = await initiativeToken(event)
  const now = new Date().toISOString()
  const existing = await directusFetch<{ data: Array<{ year?: number }> }>(
    event,
    '/items/youth_checklist_templates',
    {
      accessToken: token,
      query: { filter: { year: { _eq: year } }, fields: 'year', limit: 1 },
    },
  ).catch(() => ({ data: [] }))
  if (existing.data[0]) {
    await directusFetch(event, '/items/youth_checklist_templates', {
      method: 'PATCH',
      accessToken: token,
      query: { filter: { year: { _eq: year } } },
      body: { groups, updated_by: userId, updated_at: now },
    })
  } else {
    await directusFetch(event, '/items/youth_checklist_templates', {
      method: 'POST',
      accessToken: token,
      body: { year, groups, updated_by: userId, updated_at: now },
    })
  }
  return groups
}

export function checklistTemplateOrDefault(
  templates: Map<number, ChecklistGroup[]>,
  year: number,
): ChecklistGroup[] {
  return templates.get(year) ?? templates.get(0) ?? CANDIDATE_CHECKLIST
}

export async function archiveChecklistYear(
  event: H3Event,
  profileId: string,
  year: number,
  checklist: Record<string, boolean>,
): Promise<void> {
  const token = await initiativeToken(event)
  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/youth_checklist_history',
    {
      accessToken: token,
      query: {
        filter: { profile: { _eq: profileId }, year: { _eq: year } },
        fields: 'id',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] }))
  if (existing.data[0]) {
    await directusFetch(event, `/items/youth_checklist_history/${existing.data[0].id}`, {
      method: 'PATCH',
      accessToken: token,
      body: { checklist, archived_at: new Date().toISOString() },
    })
    return
  }
  await directusFetch(event, '/items/youth_checklist_history', {
    method: 'POST',
    accessToken: token,
    body: { profile: profileId, year, checklist, archived_at: new Date().toISOString() },
  })
}
