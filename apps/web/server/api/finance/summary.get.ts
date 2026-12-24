import { periodSchema } from '@afc/shared/weca'
import { collectFinanceCompare, collectFinanceSummary } from '../../utils/weca-summary'
import {
  getPortalScope,
  requireCan,
  resolveBranch,
  resolveZoneAreaBranchIds,
} from '../../utils/portal'

/**
 * GET /api/finance/summary?period=YYYY-MM[&compare_prior_year=true] — the
 * monthly board-sheet summary (AFC-475, US-F2 AC2). Reads the same collector
 * the returns CSV exports, so the page and the file agree by construction.
 *
 * US-A4 compare (AFC-485): `compare_prior_year=true` adds the same month one
 * year back with a remittance delta.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'weca_returns', 'read')

  const query = getQuery(event)
  const period = typeof query.period === 'string' ? query.period : ''
  const from = typeof query.from === 'string' ? query.from : ''
  const to = typeof query.to === 'string' ? query.to : ''
  // Two contracts (board request Dec 2026): `period=YYYY-MM` for a single
  // month, or `from`+`to` (inclusive YYYY-MM range) for quarter / year /
  // custom windows. Exactly one must be present.
  const hasRange =
    periodSchema.safeParse(from).success &&
    periodSchema.safeParse(to).success &&
    from <= to
  if (!hasRange && !periodSchema.safeParse(period).success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A YYYY-MM period, or a from/to YYYY-MM range, is required',
      data: { code: 'period_required' },
    })
  }
  const range = hasRange ? { from, to } : null
  const requestedBranch =
    typeof query.branch === 'string' && query.branch !== ''
      ? resolveBranch(scope, query.branch)
      : null
  // Zone/area picks (finance dashboard filter bar): resolve to branch ids
  // and intersect with any explicit branch pick (board Dec 2026 audit).
  const pickBranchIds = await resolveZoneAreaBranchIds(
    event,
    scope,
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : undefined,
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined,
  )
  const effectiveBranchIds: string[] | null = pickBranchIds
    ? requestedBranch
      ? pickBranchIds.includes(requestedBranch)
        ? [requestedBranch]
        : []
      : pickBranchIds
    : requestedBranch
      ? [requestedBranch]
      : null

  const summary = await collectFinanceSummary(
    event,
    scope,
    range ?? period,
    effectiveBranchIds,
  )
  const compare = await collectFinanceCompare(event, scope, range ?? period, summary)
  return { data: { ...summary, compare } }
})
