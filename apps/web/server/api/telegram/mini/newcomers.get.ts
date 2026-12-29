import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'
import { listItems, mergeFilters, scopeFilter } from '../../../utils/portal'
import {
  JOURNEY_FIELDS,
  buildFunnelForScope,
  loadJourneyStages,
} from '../../../utils/visitor-journey'

/** GET /api/telegram/mini/newcomers?branch= — scoped newcomer list + funnel. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canManageNewcomers) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot manage newcomers',
      data: { code: 'forbidden' },
    })
  }
  const query = getQuery(event)
  const branch =
    typeof query.branch === 'string' && query.branch.trim() !== ''
      ? query.branch.trim()
      : null
  if (branch && !miniBranchInScope(access, branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const result = await listItems<Record<string, unknown>>(
    event,
    access.scope,
    'visitors',
    {
      filter: mergeFilters(
        { event: { _null: true } },
        branch ? { branch: { _eq: branch } } : undefined,
        scopeFilter(access.scope),
      ),
      fields: JOURNEY_FIELDS,
      sort: 'next_follow_up_date,visit_date',
      limit: 50,
    },
  )
  const stages = await loadJourneyStages(event, access.scope).catch(() => [])
  const stageById = new Map(stages.map((stage) => [String(stage.id), stage]))
  const branchNames = new Map(
    access.branches.map((row) => [String(row.id), String(row.name)]),
  )
  const rows = result.data.map((row) => {
    const stage = row.journey_stage ? stageById.get(String(row.journey_stage)) : undefined
    return {
      id: String(row.id),
      branch: row.branch ? String(row.branch) : null,
      branch_name: row.branch ? (branchNames.get(String(row.branch)) ?? null) : null,
      visitor_first_name: row.visitor_first_name ?? '',
      visitor_last_name: row.visitor_last_name ?? '',
      phone: row.phone ?? null,
      email: row.email ?? null,
      visit_date: row.visit_date ?? null,
      age_group: row.age_group ?? 'unknown',
      status: row.status ?? 'new',
      follow_up_owner: row.follow_up_owner ?? null,
      next_follow_up_date: row.next_follow_up_date ?? null,
      journey_stage_key: stage?.key ?? null,
      journey_stage_name: stage?.name ?? null,
      journey_stage_entered_at: row.journey_stage_entered_at ?? null,
      next_check_in_at: row.next_check_in_at ?? null,
      last_contact_at: row.last_contact_at ?? null,
      last_contact_channel: row.last_contact_channel ?? null,
      notes: row.notes ?? null,
      source: row.source ?? null,
    }
  })
  const funnel = await buildFunnelForScope(event, access.scope).catch(() => null)
  return {
    data: {
      rows,
      branches: access.branches,
      stages: stages.map((stage) => ({
        id: String(stage.id),
        key: stage.key,
        name: stage.name,
        sequence: stage.sequence,
        target_days: stage.target_days,
        requires_pack: stage.requires_pack,
        requires_visit_outcome: stage.requires_visit_outcome,
      })),
      funnel,
    },
  }
})
