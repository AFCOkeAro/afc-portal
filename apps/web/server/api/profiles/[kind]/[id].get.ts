import { buildHierarchyProfile, type ProfileKind } from '../../../utils/hierarchy-profile'
import { getPortalScope, throwStoreUnavailable } from '../../../utils/portal'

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

  try {
    return await buildHierarchyProfile(event, scope, kind, id, year, branchesParam)
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'profile_store', '0142')
  }
})
