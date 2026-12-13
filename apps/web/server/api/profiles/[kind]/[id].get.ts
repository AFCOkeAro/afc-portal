import { buildHierarchyProfile, type ProfileKind } from '../../../utils/hierarchy-profile'
import {
  getPortalScope,
  resolveZoneAreaBranchIds,
  throwStoreUnavailable,
} from '../../../utils/portal'

/**
 * GET /api/:kind/:id/profile?year=YYYY — the progress-report payload for a
 * branch, zone or area profile page (board request Dec 2026). The collector
 * is scope fail-closed; year defaults to the current year with the collector
 * falling back to data-bearing windows.
 */
const KINDS: ProfileKind[] = ['branch', 'zone', 'area']

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const kind = getRouterParam(event, 'kind') as ProfileKind | undefined
  if (!kind || !KINDS.includes(kind)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Unknown profile kind',
      data: { code: 'profile_kind_unknown' },
    })
  }
  const id = String(getRouterParam(event, 'id'))
  const raw = getQuery(event)
  const year =
    typeof raw.year === 'string' && /^\d{4}$/.test(raw.year)
      ? Number(raw.year)
      : undefined
  const branchesParam =
    typeof raw.branches === 'string' && raw.branches !== ''
      ? raw.branches
          .split(',')
          .map((value) => value.trim())
          .filter((value) => /^[0-9a-f-]{36}$/i.test(value))
      : undefined
  // Location picks (profile filter bar): zone/area resolve to branch ids
  // and intersect with the unit branches fail-closed in the collector.
  const zoneParam = typeof raw.zone === 'string' && raw.zone !== '' ? raw.zone : undefined
  const areaParam = typeof raw.area === 'string' && raw.area !== '' ? raw.area : undefined
  const branchParam =
    typeof raw.branch === 'string' && raw.branch !== '' ? raw.branch : undefined
  const pickBranchIds = await resolveZoneAreaBranchIds(event, scope, zoneParam, areaParam)
  // Location picks INTERSECT: the filter bar presets area+zone+branch
  // together, so unioning them made the branch pick a no-op (the zone set
  // swallowed it). Each present constraint narrows the previous one; an
  // empty intersection stays empty (fail-closed in the collector).
  const constraints: string[][] = []
  if (branchesParam && branchesParam.length > 0) constraints.push(branchesParam)
  if (pickBranchIds) constraints.push(pickBranchIds)
  if (branchParam) constraints.push([branchParam])
  let requestedBranches: string[] | undefined
  if (constraints.length > 0) {
    let acc = constraints[0] as string[]
    for (const next of constraints.slice(1)) {
      const allowed = new Set(next)
      acc = acc.filter((branchId) => allowed.has(branchId))
    }
    requestedBranches = acc
  }
  // Compare year (board Dec 2026): same dates in a different calendar year.
  const compareYear =
    typeof raw.compare_year === 'string' && /^\d{4}$/.test(raw.compare_year)
      ? Number(raw.compare_year)
      : undefined
  // Explicit report window (custom dates from the filter bar).
  const isoDate = (value: unknown): string | null =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null
  const fromParam = isoDate(raw.from)
  const toParam = isoDate(raw.to)
  const requestedWindow =
    fromParam && toParam && fromParam <= toParam
      ? { from: fromParam, to: toParam }
      : undefined

  try {
    return await buildHierarchyProfile(
      event,
      scope,
      kind,
      id,
      year,
      requestedBranches,
      requestedWindow,
      compareYear,
    )
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'profile_store', '0142')
  }
})
