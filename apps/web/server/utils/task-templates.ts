import type { H3Event } from 'h3'
import { TASK_TEMPLATES, type TaskTemplate } from '@afc/shared'
import { getPortalScope, listItems, type PortalScope } from './portal'

interface OverrideRow {
  template_key: string
  label: string
  description: string
  steps: TaskTemplate['steps']
}

/** Built-in task templates with any saved per-template override applied. */
export async function loadEffectiveTaskTemplates(
  event: H3Event,
  scopeInput?: PortalScope,
): Promise<TaskTemplate[]> {
  const scope = scopeInput ?? (await getPortalScope(event))
  let rows: OverrideRow[]
  try {
    const res = await listItems<OverrideRow>(event, scope, 'task_template_overrides', {
      fields: ['template_key', 'label', 'description', 'steps'],
      limit: -1,
    })
    rows = res.data ?? []
  } catch {
    rows = []
  }
  const byKey = new Map(rows.map((row) => [String(row.template_key), row]))
  return TASK_TEMPLATES.map((base) => {
    const override = byKey.get(base.id)
    if (!override) return { ...base, steps: base.steps.map((step) => ({ ...step })) }
    const steps =
      Array.isArray(override.steps) && override.steps.length > 0
        ? (override.steps as TaskTemplate['steps']).map((step) => ({
            title: String(step.title ?? ''),
            priority: step.priority ?? 'normal',
            dueOffsetDays:
              step.dueOffsetDays === null || step.dueOffsetDays === undefined
                ? null
                : Number(step.dueOffsetDays),
          }))
        : base.steps.map((step) => ({ ...step }))
    return {
      ...base,
      label: String(override.label ?? base.label),
      description: String(override.description ?? base.description),
      steps,
    }
  })
}
