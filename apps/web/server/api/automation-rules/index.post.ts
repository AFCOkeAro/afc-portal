import { directusFetch } from '../../utils/directus'
import {
  automationRuleInputSchema,
  automationToken,
  mapAutomationRule,
  validateAutomationRuleScope,
} from '../../utils/automation-rules'
import { getPortalScope, throwValidation } from '../../utils/portal'

/** POST /api/automation-rules — create or update an IF/ELSE rule. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const parsed = automationRuleInputSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const input = parsed.data
  validateAutomationRuleScope(scope, input)
  const token = await automationToken(event)
  const now = new Date().toISOString()
  const body = {
    name: input.name.trim(),
    description: input.description?.trim() || null,
    branch: input.branch ?? null,
    trigger_type: input.trigger_type,
    conditions: input.conditions,
    condition_match: input.condition_match,
    if_actions: input.if_actions,
    else_actions: input.else_actions,
    status: input.status,
    updated_by: scope.session.user.id,
    updated_at: now,
  }
  if (input.id) {
    const existing = await directusFetch<{
      data: { id: string; branch?: string | null } | null
    }>(event, `/items/automation_rules/${input.id}`, {
      accessToken: token,
      query: { fields: 'id,branch' },
    }).catch(() => ({ data: null }))
    if (!existing.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That automation rule was not found',
        data: { code: 'not_found' },
      })
    }
    if (
      !scope.isArea &&
      existing.data.branch &&
      !scope.branchIds.includes(String(existing.data.branch))
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That rule is outside your branch scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
    const updated = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/automation_rules/${input.id}`,
      { method: 'PATCH', accessToken: token, body },
    )
    return { data: mapAutomationRule(updated.data) }
  }
  const created = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/automation_rules',
    {
      method: 'POST',
      accessToken: token,
      body: {
        ...body,
        created_by: scope.session.user.id,
        created_at: now,
      },
    },
  )
  return { data: mapAutomationRule(created.data) }
})
