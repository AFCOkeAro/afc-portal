import { normalizePersonTags } from '@afc/shared'
import type { DepartmentMinistryCreate } from '@afc/shared'
import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  updateItem,
} from '../../utils/portal'

/**
 * POST /api/departments/seed-ministries — create the ministry units
 * and auto-assign current holders (UX round 4, extended Dec-11).
 *
 * Units: Teacher, Usher, AVS, Minister, Chorister, Pastor, Altar Worker —
 * all area-wide. Matching reads people.worker_roles prefixes
 * (Teacher (2023), Minister (2025), Usher (2021), AVS …, Chorister …,
 * Pastor (2018), Altar Worker (2008)) and links every holder into their
 * unit as a member (reactivates stale rows, never duplicates).
 * Area admins only. Existing units are reused, never duplicated.
 * Returns per-unit created/exists counts plus linked/skipped counts.
 *
 * Writes are 429-tolerant (Directus token-bucket): a 429 backs off per the
 * Retry-After header and retries the same write up to 5 times, so a large
 * holder list cannot abort the seed halfway through.
 */
const UNITS = [
  {
    key: 'teacher',
    name: 'Teacher',
    code: 'TEACHERS',
    type: 'worship',
    match: /^teacher/i,
  },
  { key: 'usher', name: 'Usher', code: 'USHERS', type: 'ushering', match: /^usher/i },
  { key: 'avs', name: 'AVS', code: 'AVS', type: 'outreach', match: /^avs(\s|$|\()/i },
  {
    key: 'minister',
    name: 'Minister',
    code: 'MINISTERS',
    type: 'worship',
    match: /^minister(\s|$|\()/i,
  },
  {
    key: 'chorister',
    name: 'Chorister',
    code: 'CHORISTERS',
    type: 'worship',
    match: /^chorister/i,
  },
  {
    key: 'pastor',
    name: 'Pastor',
    code: 'PASTORS',
    type: 'welfare',
    match: /^pastor(\s|$|\()/i,
  },
  {
    key: 'altar_worker',
    name: 'Altar Worker',
    code: 'ALTAR_WORKERS',
    type: 'ushering',
    match: /^altar\s+worker/i,
  },
] as const satisfies ReadonlyArray<{
  key: string
  name: string
  code: string
  type: DepartmentMinistryCreate['department_type']
  match: RegExp
}>

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'create')
  if (
    scope.session.user.staffRole !== 'area_admin' &&
    scope.session.user.staffRole !== 'super_admin'
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only the area team can seed ministry units',
      data: { code: 'not_permitted' },
    })
  }

  const area = String(
    (typeof getQuery(event).area === 'string' && getQuery(event).area) ||
      scope.areaId ||
      '',
  )
  if (!area) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An area is required',
      data: { code: 'validation_error', fields: { area: 'Pick the area to seed into' } },
    })
  }
  await findScopedItem(event, scope, 'areas', area, { fields: ['id'] }).catch(() => {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  })

  const now = new Date().toISOString().slice(0, 10)
  const results: Array<Record<string, unknown>> = []

  // Directus answers 429 with Retry-After when the token bucket empties.
  // Sleep that long (default 1s, capped at 10s) and retry the same call.
  async function withRetry<T>(label: string, attempt: () => Promise<T>): Promise<T> {
    for (let trial = 0; ; trial += 1) {
      try {
        return await attempt()
      } catch (cause) {
        const status =
          (cause as { statusCode?: number; status?: number })?.statusCode ??
          (cause as { statusCode?: number; status?: number })?.status
        if (status !== 429 || trial >= 5) throw cause
        const retryAfter = Number(
          (cause as { data?: { retryAfterMs?: unknown } })?.data?.retryAfterMs,
        )
        const waitMs = Math.min(
          10000,
          Math.max(1000, Number.isFinite(retryAfter) ? (retryAfter as number) : 1000),
        )
        console.info(
          JSON.stringify({
            event: 'ministry_seed_throttled',
            label,
            trial: trial + 1,
            waitMs,
          }),
        )
        await new Promise((resolve) => setTimeout(resolve, waitMs))
      }
    }
  }

  for (const unit of UNITS) {
    // Reuse the existing unit when the code already exists.
    const existing = await listItems<Record<string, unknown>>(
      event,
      scope,
      'departments',
      { filter: { code: { _eq: unit.code } }, fields: ['id'], limit: 1 },
    ).catch(() => null)
    const departmentId =
      existing && existing.data[0]
        ? String(existing.data[0].id)
        : String(
            (
              await createItem<Record<string, unknown>>(event, scope, 'departments', {
                name: unit.name,
                code: unit.code,
                department_type: unit.type,
                branch: null,
                zone: null,
                area,
                leader_person: null,
                description: `${unit.name} ministry unit (seeded UX round 4).`,
                status: 'active',
              })
            ).id,
          )
    // Auto-assign: every person whose worker_roles prefix matches.
    const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: {},
      fields: ['id', 'worker_roles'],
      limit: -1,
    }).catch(() => ({ data: [] as Record<string, unknown>[] }))
    const holders = (people.data ?? []).filter((row) => {
      const roles = Array.isArray(row.worker_roles) ? row.worker_roles : []
      return roles.some((r) => unit.match.test(String(r).trimStart()))
    })
    let linked = 0
    let skipped = 0
    for (const holder of holders) {
      const personId = String(holder.id)
      const link = await withRetry(`link-check:${unit.key}`, () =>
        listItems<Record<string, unknown>>(event, scope, 'people_departments', {
          filter: {
            _and: [{ departments: { _eq: departmentId } }, { people: { _eq: personId } }],
          },
          fields: ['id', 'status'],
          limit: 1,
        }).catch(() => null),
      )
      const row = link?.data?.[0]
      if (row && row.status !== 'active') {
        await withRetry(`link-reactivate:${unit.key}`, () =>
          updateItem(event, scope, 'people_departments', String(row.id), {
            status: 'active',
            role: 'member',
          }),
        )
        linked += 1
      } else if (!row) {
        await withRetry(`link-create:${unit.key}`, () =>
          createItem(event, scope, 'people_departments', {
            departments: departmentId,
            people: personId,
            role: 'member',
            joined_at: now,
            status: 'active',
          }),
        )
        linked += 1
      } else {
        skipped += 1
      }
    }
    // Branch breakdown (board Dec 2026): create one child unit per active
    // branch in this area and link only that branch's active matching
    // members as members — never leaders.
    let branchUnits = 0
    let branchLinks = 0
    try {
      const branches = await listItems<{ id: string; name: string; code: string | null }>(
        event,
        scope,
        'branches',
        {
          filter: { status: { _eq: 'active' }, area: { _eq: area } },
          fields: ['id', 'name', 'code'],
          sort: 'name',
          limit: -1,
        },
      )
      const branchPeople = await listItems<Record<string, unknown>>(
        event,
        scope,
        'people',
        {
          filter: { status: { _eq: 'active' } },
          fields: ['id', 'branch', 'worker_roles', 'status'],
          limit: -1,
        },
      ).catch(() => ({ data: [] as Record<string, unknown>[] }))
      for (const branch of branches.data ?? []) {
        const branchKey = String(branch.code || branch.name || branch.id)
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
        if (!branchKey) continue
        const childCode = `${unit.code}-${branchKey}`
        const existingChild = await listItems<Record<string, unknown>>(
          event,
          scope,
          'departments',
          { filter: { code: { _eq: childCode } }, fields: ['id'], limit: 1 },
        ).catch(() => null)
        let childId = existingChild?.data?.[0] ? String(existingChild.data[0].id) : ''
        if (!childId) {
          const createdChild = await withRetry(`branch-unit:${childCode}`, () =>
            createItem<Record<string, unknown>>(event, scope, 'departments', {
              name: `${unit.name} — ${branch.name}`,
              code: childCode,
              department_type: unit.type,
              branch: String(branch.id),
              zone: null,
              area,
              parent_department: departmentId,
              leader_person: null,
              description: `Branch ministry unit — ${unit.name} (${branch.name}). Members only; no leader assigned.`,
              status: 'active',
            }),
          )
          childId = String(createdChild.id)
          branchUnits += 1
        }
        const branchHolders = (branchPeople.data ?? []).filter((row) => {
          if (String(row.branch ?? '') !== String(branch.id)) return false
          const roles = Array.isArray(row.worker_roles) ? row.worker_roles : []
          return roles.some((r) => unit.match.test(String(r).trimStart()))
        })
        for (const holder of branchHolders) {
          const personId = String(holder.id)
          const link = await withRetry(`branch-link-check:${childCode}`, () =>
            listItems<Record<string, unknown>>(event, scope, 'people_departments', {
              filter: {
                _and: [{ departments: { _eq: childId } }, { people: { _eq: personId } }],
              },
              fields: ['id', 'status'],
              limit: 1,
            }).catch(() => null),
          )
          const row = link?.data?.[0]
          if (row && row.status !== 'active') {
            await withRetry(`branch-link-reactivate:${childCode}`, () =>
              updateItem(event, scope, 'people_departments', String(row.id), {
                status: 'active',
                role: 'member',
              }),
            )
            branchLinks += 1
          } else if (!row) {
            await withRetry(`branch-link-create:${childCode}`, () =>
              createItem(event, scope, 'people_departments', {
                departments: childId,
                people: personId,
                role: 'member',
                joined_at: now,
                status: 'active',
              }),
            )
            branchLinks += 1
          }
        }
      }
    } catch {
      // Branch breakdown is additive; the area unit seeding above still stands.
    }
    results.push({
      unit: unit.name,
      code: unit.code,
      departmentId,
      linked,
      skipped,
      branch_units: branchUnits,
      branch_links: branchLinks,
    })
  }

  // Tag vocabulary: register the unit names as governed tags.
  try {
    const adminToken = await directusAdminToken(event)
    for (const unit of UNITS) {
      const [tagName] = normalizePersonTags(unit.name)
      if (!tagName) continue
      const existing = await directusFetch<{ data: Array<{ id: string }> }>(
        event,
        '/items/tags',
        {
          accessToken: adminToken,
          query: { filter: { name: { _eq: tagName } }, fields: 'id', limit: 1 },
        },
      )
      if ((existing.data ?? []).length === 0) {
        await directusFetch(event, '/items/tags', {
          method: 'POST',
          accessToken: adminToken,
          body: { name: tagName },
        })
      }
    }
  } catch {
    /* Vocabulary write is best-effort. */
  }

  return { data: results }
})
