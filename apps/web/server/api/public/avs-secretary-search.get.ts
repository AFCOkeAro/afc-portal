import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'
import { applyPublicCors } from '../../utils/public-cors'

interface PersonCandidate {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  branch?: string | null
  worker_roles?: unknown
}

interface Suggestion {
  id: string
  name: string
  role_label: string
  branch_name: string | null
  score: number
}

interface SearchSources {
  people: PersonCandidate[]
  secretaryIds: Set<string>
  pastorIds: Set<string>
  branchNames: Map<string, string>
}

const WORKER_ROLE_PATTERN = /teacher|minister|pastor|avs|secretary/i

function personRoles(row: PersonCandidate): string[] {
  const raw = row.worker_roles
  if (Array.isArray(raw)) return raw.map((role) => String(role ?? '').trim())
  return typeof raw === 'string' && raw.trim() ? [raw.trim()] : []
}

function displayName(row: PersonCandidate): string {
  return (
    [
      String(row.preferred_name ?? '').trim() || String(row.first_name ?? '').trim(),
      String(row.last_name ?? '').trim(),
    ]
      .filter(Boolean)
      .join(' ') || 'Unnamed worker'
  )
}

function roleLabel(roles: string[], isSecretary: boolean, isPastor: boolean): string {
  const relevant = roles
    .map((role) => role.replace(/\s*\(\d{4}\)\s*$/, '').trim())
    .filter((role) => WORKER_ROLE_PATTERN.test(role))
  const labels = [...new Set(relevant)]
  if (isSecretary) labels.push('AVS Secretary')
  if (isPastor) labels.push('Pastor')
  return [...new Set(labels)].slice(0, 2).join(' · ') || 'Worker'
}

function enforceSearchRateLimit(event: Parameters<typeof applyPublicCors>[0]): void {
  const headers = event.node.req.headers as Record<string, string | string[] | undefined>
  const limit = checkPublicRateLimit(
    resolveRateLimitKey(
      headers,
      event.node.req.socket?.remoteAddress,
      'avs-secretary-search',
    ),
    Date.now(),
    { maxRequests: 120 },
  )
  if (limit.allowed) return
  setResponseHeader(
    event,
    'Retry-After',
    Math.max(1, Math.ceil(limit.retryAfterMs / 1000)),
  )
  throw createError({
    statusCode: 429,
    statusMessage: 'Too many searches — try again shortly',
  })
}

async function loadSearchSources(
  event: Parameters<typeof directusFetch>[0],
  token: string,
  q: string,
): Promise<SearchSources> {
  const [peopleRes, linksRes, branchesRes] = await Promise.all([
    directusFetch<{ data: PersonCandidate[] }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: {
          _and: [
            { status: { _eq: 'active' } },
            {
              _or: [
                { first_name: { _icontains: q } },
                { last_name: { _icontains: q } },
                { preferred_name: { _icontains: q } },
                { other_names: { _icontains: q } },
              ],
            },
          ],
        },
        fields: 'id,first_name,last_name,preferred_name,branch,worker_roles',
        sort: 'last_name,first_name',
        limit: 120,
      },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ person?: string | null }> }>(
      event,
      '/items/outreach_location_secretaries',
      { accessToken: token, query: { fields: 'person', limit: -1 } },
    ).catch(() => ({ data: [] })),
    directusFetch<{
      data: Array<{ id: string; name?: string | null; pastor?: string | null }>
    }>(event, '/items/branches', {
      accessToken: token,
      query: { fields: 'id,name,pastor', limit: -1 },
    }).catch(() => ({ data: [] })),
  ])
  const idsOf = (values: Array<string | null | undefined>): Set<string> =>
    new Set(values.map((value) => String(value ?? '')).filter(Boolean))
  return {
    people: peopleRes.data ?? [],
    secretaryIds: idsOf((linksRes.data ?? []).map((row) => row.person)),
    pastorIds: idsOf((branchesRes.data ?? []).map((row) => row.pastor)),
    branchNames: new Map(
      (branchesRes.data ?? []).map((row) => [String(row.id), String(row.name ?? '')]),
    ),
  }
}

function buildSuggestions(
  sources: SearchSources,
  q: string,
): Array<Omit<Suggestion, 'score'>> {
  const needle = q.toLowerCase()
  const suggestions: Suggestion[] = []
  for (const person of sources.people) {
    const id = String(person.id)
    const roles = personRoles(person)
    const hasRole = roles.some((role) => WORKER_ROLE_PATTERN.test(role))
    const isSecretary = sources.secretaryIds.has(id)
    const isPastor = sources.pastorIds.has(id)
    if (!hasRole && !isSecretary && !isPastor) continue
    const name = displayName(person)
    const lower = name.toLowerCase()
    const score = lower.startsWith(needle)
      ? 0
      : lower.split(/\s+/).some((part) => part.startsWith(needle))
        ? 1
        : 2
    suggestions.push({
      id,
      name,
      role_label: roleLabel(roles, isSecretary, isPastor),
      branch_name: person.branch
        ? (sources.branchNames.get(String(person.branch)) ?? null)
        : null,
      score,
    })
  }
  return suggestions
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .slice(0, 8)
    .map((suggestion) => ({
      id: suggestion.id,
      name: suggestion.name,
      role_label: suggestion.role_label,
      branch_name: suggestion.branch_name,
    }))
}

/** GET /api/public/avs-secretary-search?q= — public typeahead for weekly report names. */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  enforceSearchRateLimit(event)
  const query = getQuery(event)
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 60) : ''
  if (q.length < 2) return { data: [] }
  const token = await directusAdminToken(event).catch(() => '')
  if (!token) return { data: [] }
  const sources = await loadSearchSources(event, token, q)
  return { data: buildSuggestions(sources, q) }
})
