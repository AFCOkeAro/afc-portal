import type { H3Event } from 'h3'
import { WORSHIP_TEMPLATES, type WorshipTemplate } from '@afc/shared'
import { getPortalScope, listItems, type PortalScope } from './portal'

interface OverrideRow {
  template_key: string
  name: string
  description?: string | null
  service_type: WorshipTemplate['serviceType']
  items: WorshipTemplate['items']
}

/** Built-in worship templates with any saved per-template edits applied. */
export async function loadEffectiveWorshipTemplates(
  event: H3Event,
  scopeInput?: PortalScope,
): Promise<WorshipTemplate[]> {
  const scope = scopeInput ?? (await getPortalScope(event))
  let rows: OverrideRow[] = []
  try {
    const res = await listItems<OverrideRow>(event, scope, 'service_template_overrides', {
      fields: ['template_key', 'name', 'description', 'service_type', 'items'],
      limit: -1,
    })
    rows = res.data ?? []
  } catch {
    // Keep the built-in catalogue when overrides are unavailable.
  }
  const byKey = new Map(rows.map((row) => [String(row.template_key), row]))
  return WORSHIP_TEMPLATES.map((base) => {
    const override = byKey.get(base.id)
    if (!override) return { ...base, items: base.items.map((item) => ({ ...item })) }
    const rawItems = Array.isArray(override.items) ? override.items : []
    const items = rawItems
      .map((item) => ({
        title: String((item as { title?: unknown })?.title ?? '').trim(),
        durationMin: Number((item as { durationMin?: unknown })?.durationMin ?? 0),
      }))
      .filter(
        (item) =>
          item.title !== '' && Number.isFinite(item.durationMin) && item.durationMin > 0,
      )
    return {
      ...base,
      name: String(override.name || base.name),
      description: String(override.description ?? base.description),
      serviceType: (override.service_type ||
        base.serviceType) as WorshipTemplate['serviceType'],
      items: items.length > 0 ? items : base.items.map((item) => ({ ...item })),
    }
  })
}
