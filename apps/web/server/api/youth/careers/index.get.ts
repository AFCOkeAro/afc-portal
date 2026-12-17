import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  branchNames,
  getPortalScope,
  listItems,
  requireCan,
  scopeFilter,
} from '../../../utils/portal'
import { resolveZonesMap } from '../../../utils/youth-trackers'

interface PersonRow {
  id: string | number
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  branch?: string | null
}

/** GET /api/youth/careers — scoped youth career & entrepreneur profiles. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const [peopleRes, branches, names, zones] = await Promise.all([
    listItems<PersonRow>(event, scope, 'people', {
      filter: scopeFilter(scope),
      fields: ['id', 'first_name', 'last_name', 'preferred_name', 'branch'],
      limit: -1,
    }).catch(() => ({ data: [] as PersonRow[] })),
    listItems<{ id: string | number; zone?: string | null }>(event, scope, 'branches', {
      fields: ['id', 'zone'],
      limit: -1,
    }).catch(() => ({
      data: [] as Array<{ id: string | number; zone?: string | null }>,
    })),
    branchNames(event, scope).catch(() => new Map<string, string>()),
    resolveZonesMap(event, scope).catch(() => new Map<string, string>()),
  ])
  const peopleById = new Map<string, PersonRow>()
  for (const person of peopleRes.data) peopleById.set(String(person.id), person)
  const zoneByBranch = new Map(
    branches.data.map((row: { id: string | number; zone?: string | null }) => [
      String(row.id),
      row.zone ? String(row.zone) : null,
    ]),
  )
  const accessToken = await directusAdminToken(event)
  const rows = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/youth_career_profiles',
    {
      accessToken,
      query: { fields: '*', sort: '-updated_at', limit: -1 },
    },
  ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  const visibleIds = new Set(peopleById.keys())
  const data = rows.data
    .filter((row) => row.person && visibleIds.has(String(row.person)))
    .map((row) => {
      const person = peopleById.get(String(row.person))
      const branchId = person?.branch ? String(person.branch) : null
      const zoneId = branchId ? (zoneByBranch.get(branchId) ?? null) : null
      const preferred = String(person?.preferred_name ?? '').trim()
      const name =
        preferred ||
        [person?.first_name, person?.last_name].filter(Boolean).join(' ').trim() ||
        'Unnamed youth'
      return {
        ...row,
        id: String(row.id),
        person_name: name,
        branch: branchId,
        branch_name: branchId ? (names.get(branchId) ?? null) : null,
        zone: zoneId,
        zone_name: zoneId ? (zones.get(zoneId) ?? null) : null,
      }
    })
  return { data, meta: { total: data.length } }
})
