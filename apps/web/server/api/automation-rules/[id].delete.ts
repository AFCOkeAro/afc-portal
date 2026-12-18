import { directusFetch } from '../../utils/directus'
import { automationToken } from '../../utils/automation-rules'
import { can, getPortalScope } from '../../utils/portal'

/** DELETE /api/automation-rules/:id — remove a rule (branch-scope checked). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!can(scope, 'people', 'update')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot delete automation rules',
      data: { code: 'forbidden' },
    })
  }
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A rule id is required' })
  }
  const token = await automationToken(event)
  const existing = await directusFetch<{
    data: { id: string; branch?: string | null } | null
  }>(event, `/items/automation_rules/${id}`, {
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
  await directusFetch(event, `/items/automation_rules/${id}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return { data: { id, deleted: true } }
})
