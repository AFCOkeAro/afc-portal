import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import { mergeFilters, scopeFilter, type PortalScope } from './portal'

const EDUCATION_MAP: Record<string, string> = {
  primary: 'primary',
  secondary: 'secondary',
  undergraduate: 'undergraduate',
  post_secondary: 'other',
  post_tertiary: 'postgraduate',
}

const STUDY_MAP: Record<string, string> = {
  '100': 'freshman',
  '200': 'sophomore',
  '300': 'junior',
  '400': 'senior',
  '500': 'final_year',
  '600': 'final_year',
  freshman: 'freshman',
  sophomore: 'sophomore',
  junior: 'junior',
  senior: 'senior',
  final_year: 'final_year',
}

const CLASS_MAP: Record<string, string> = {
  upper_basic_1: 'jss1',
  upper_basic_2: 'jss2',
  upper_basic_3: 'jss3',
}

const DEPT_MAP: Record<string, string> = {
  art: 'arts',
  commercial: 'commerce',
  science: 'science',
}

async function profileToken(event: H3Event): Promise<string> {
  try {
    const admin = await directusAdminToken(event)
    if (admin) return admin
  } catch {
    // Fall back to the configured server token.
  }
  return String(useRuntimeConfig(event).directusServerToken ?? '')
}

async function createWithRetry(
  event: H3Event,
  token: string,
  body: Record<string, unknown>,
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await directusFetch(event, '/items/youth_profiles', {
        method: 'POST',
        accessToken: token,
        body,
      })
      return
    } catch (error) {
      const status =
        (error as { statusCode?: number; status?: number })?.statusCode ??
        (error as { status?: number })?.status
      if (status === 429 && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)))
        continue
      }
      return
    }
  }
}

/**
 * Populate missing youth_profiles from the shared People database when a
 * person is marked youth / has an education record. Existing profiles are
 * left untouched; only absent links are created. Best-effort and fail-open:
 * a failure never breaks the directory read.
 */
export async function syncYouthProfilesFromPeople(
  event: H3Event,
  scope: PortalScope,
): Promise<void> {
  try {
    const token = await profileToken(event)
    // Derived sync read: the caller already passed the youth_profiles route
    // gate, but its custom role may lack Directus people:read. Read the narrow
    // fields with the server/admin token and keep the same branch scope.
    const people: Array<Record<string, unknown>> = []
    for (let page = 1; page <= 20; page += 1) {
      const res = await directusFetch<{
        data: Array<Record<string, unknown>>
        meta?: { total?: number }
      }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: mergeFilters(scopeFilter(scope), { status: { _neq: 'archived' } }),
          fields:
            'id,membership_status,education_level,institution,course_of_study,undergraduate_level,secondary_level,secondary_department,branch,status',
          page,
          limit: 500,
        },
      })
      const rows = res.data ?? []
      people.push(...rows)
      if (rows.length < 500) break
      if (typeof res.meta?.total === 'number' && people.length >= res.meta.total) break
    }
    const candidates = people.filter((row) => {
      const education = String(row.education_level ?? '')
      return (
        ['secondary', 'undergraduate', 'post_secondary', 'post_tertiary'].includes(
          education,
        ) || row.membership_status === 'youth'
      )
    })
    if (candidates.length === 0) return
    const existingRes = await directusFetch<{ data: Array<{ person?: string }> }>(
      event,
      '/items/youth_profiles',
      {
        accessToken: token,
        query: { fields: 'person', limit: -1 },
      },
    ).catch(() => ({ data: [] }))
    const existing = new Set(
      (existingRes.data ?? []).map((row) => String(row.person ?? '')).filter(Boolean),
    )
    const missing = candidates.filter((row) => !existing.has(String(row.id)))
    if (missing.length === 0) return
    const branchRes = await directusFetch<{
      data: Array<{ id: string; zone: string | null }>
    }>(event, '/items/branches', {
      accessToken: token,
      query: {
        filter: {
          id: {
            _in: [...new Set(missing.map((r) => String(r.branch ?? '')).filter(Boolean))],
          },
        },
        fields: 'id,zone',
        limit: -1,
      },
    }).catch(() => ({ data: [] as Array<{ id: string; zone: string | null }> }))
    const zoneByBranch = new Map(
      branchRes.data.map((row) => [String(row.id), row.zone ? String(row.zone) : null]),
    )
    const now = new Date().toISOString()
    const queue = [...missing]
    const workers = Array.from({ length: Math.min(5, queue.length) }, async () => {
      for (;;) {
        const person = queue.shift()
        if (!person) return
        const branchId = person.branch ? String(person.branch) : null
        const education = String(person.education_level ?? '')
        const profile: Record<string, unknown> = {
          person: String(person.id),
          education_level: EDUCATION_MAP[education] ?? null,
          institution:
            typeof person.institution === 'string' && person.institution.trim()
              ? person.institution.trim()
              : null,
          course:
            typeof person.course_of_study === 'string' && person.course_of_study.trim()
              ? person.course_of_study.trim()
              : null,
          study_level: STUDY_MAP[String(person.undergraduate_level ?? '')] ?? null,
          secondary_class: CLASS_MAP[String(person.secondary_level ?? '')] ?? null,
          secondary_department:
            DEPT_MAP[String(person.secondary_department ?? '')] ?? null,
          branch: branchId,
          zone: branchId ? (zoneByBranch.get(branchId) ?? null) : null,
          status: String(person.status ?? 'active') === 'active' ? 'active' : 'inactive',
          created_at: now,
          updated_at: now,
        }
        await createWithRetry(event, token, profile)
      }
    })
    await Promise.all(workers)
  } catch {
    // Sync is a convenience; the profile list still renders.
  }
}
