import { directusFetch } from '../../utils/directus'
import { automationToken, mapAutomationRule } from '../../utils/automation-rules'
import { can, getPortalScope } from '../../utils/portal'

/** GET /api/automation-rules — IF/ELSE automation rules in scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!can(scope, 'people', 'read')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot read automation rules',
      data: { code: 'forbidden' },
    })
  }
  const token = await automationToken(event)
  const filter = scope.isArea
    ? undefined
    : { _or: [{ branch: { _in: scope.branchIds } }, { branch: { _null: true } }] }
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/automation_rules',
    {
      accessToken: token,
      query: {
        ...(filter ? { filter } : {}),
        fields: '*',
        sort: '-updated_at',
        limit: -1,
      },
    },
  )
  return { data: (res.data ?? []).map(mapAutomationRule) }
})
