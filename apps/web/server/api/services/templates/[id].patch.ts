import { worshipTemplateUpdateSchema, WORSHIP_TEMPLATES } from '@afc/shared'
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
 * PATCH /api/services/templates/:id — edit a worship planner template.
 * Saves an override row; GET templates / planning read the edited definition.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_services', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!WORSHIP_TEMPLATES.some((template) => template.id === id)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Unknown service template',
      data: { code: 'not_found' },
    })
  }
  const parsed = worshipTemplateUpdateSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const now = new Date().toISOString()
  try {
    const existing = await listItems<{ template_key: string }>(
      event,
      scope,
      'service_template_overrides',
      {
        filter: { template_key: { _eq: id } },
        fields: ['template_key'],
        limit: 1,
      },
    )
    const payload = {
      name: form.name,
      description: form.description,
      service_type: form.serviceType,
      items: form.items,
      updated_by: scope.session.user.id,
      updated_at: now,
    }
    let saved: Record<string, unknown>
    if (existing.data[0]) {
      saved = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'service_template_overrides',
        String(existing.data[0].template_key),
        payload,
      )
    } else {
      saved = await createItem<Record<string, unknown>>(
        event,
        scope,
        'service_template_overrides',
        { template_key: id, ...payload },
      )
    }
    return {
      data: {
        id,
        name: form.name,
        description: form.description,
        serviceType: form.serviceType,
        items: form.items,
        updated_at: saved.updated_at ?? now,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'service_template_store', '0305')
  }
})
