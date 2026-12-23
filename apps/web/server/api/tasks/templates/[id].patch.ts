import { taskTemplateUpdateSchema, TASK_TEMPLATES } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * PATCH /api/tasks/templates/:id — edit a task checklist template.
 * Saves an override row; applying the template / GET templates now read the
 * edited label, description and ordered steps.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'tasks', 'update')
  const id = getRouterParam(event, 'id') ?? ''
  if (!TASK_TEMPLATES.some((template) => template.id === id)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Unknown checklist template',
      data: { code: 'not_found' },
    })
  }
  const parsed = taskTemplateUpdateSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const now = new Date().toISOString()
  try {
    const existing = await listItems<{ template_key: string }>(
      event,
      scope,
      'task_template_overrides',
      {
        filter: { template_key: { _eq: id } },
        fields: ['template_key'],
        limit: 1,
      },
    )
    const payload = {
      label: form.label,
      description: form.description,
      steps: form.steps,
      updated_by: scope.session.user.id,
      updated_at: now,
    }
    let saved: Record<string, unknown>
    if (existing.data[0]) {
      saved = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'task_template_overrides',
        String(existing.data[0].template_key),
        payload,
      )
    } else {
      saved = await createItem<Record<string, unknown>>(
        event,
        scope,
        'task_template_overrides',
        { template_key: id, ...payload },
      )
    }
    return {
      data: {
        id,
        label: form.label,
        description: form.description,
        steps: form.steps,
        updated_at: saved.updated_at ?? now,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'task_template_store', '0272')
  }
})
