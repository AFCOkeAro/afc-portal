import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  automationToken,
  mapAutomationRule,
  runAutomationRule,
} from '../../../utils/automation-rules'
import { can, getPortalScope } from '../../../utils/portal'

const bodySchema = z.object({
  confirm: z.boolean().default(false),
})

/** POST /api/automation-rules/:id/run — preview (confirm false) or apply actions. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!can(scope, 'people', 'update')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot run automation rules',
      data: { code: 'forbidden' },
    })
  }
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A rule id is required' })
  }
  const parsed = bodySchema.safeParse((await readBody(event).catch(() => ({}))) ?? {})
  const confirm = parsed.success ? parsed.data.confirm : false
  const token = await automationToken(event)
  const existing = await directusFetch<{
    data: Record<string, unknown> | null
  }>(event, `/items/automation_rules/${id}`, {
    accessToken: token,
    query: { fields: '*' },
  }).catch(() => ({ data: null }))
  if (!existing.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That automation rule was not found',
      data: { code: 'not_found' },
    })
  }
  const rule = mapAutomationRule(existing.data)
  if (!scope.isArea && rule.branch && !scope.branchIds.includes(rule.branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That rule is outside your branch scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const summary = await runAutomationRule(event, scope, rule, confirm)
  return { data: summary }
})
