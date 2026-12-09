import { departmentMinistryCreateSchema, normalizePersonTags } from '@afc/shared'

// Unit shape mirrors departmentMinistryCreateSchema (minus area): the
// registry type guards the seed payload if a unit ever fans out
// through the POST route.
void departmentMinistryCreateSchema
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
 * POST /api/departments/seed-ministries — create the five ministry units
 * and auto-assign current holders (UX round 4).
 *
 * Units: Teacher, Usher, AVS, Minister, Chorister — all area-wide.
 * Matching reads people.worker_roles prefixes (Teacher (2023), Minister
 * (2025), Usher (2021), AVS …, Chorister …) and links every holder into
 * their unit as a member (reactivates stale rows, never duplicates).
 * Area admins only. Existing units are reused, never duplicated.
 * Returns per-unit created/exists counts plus linked/skipped counts.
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
] as const satisfies ReadonlyArray<{
  key: string
  name: string
  code: string
  type: string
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
      const link = await listItems<Record<string, unknown>>(
        event,
        scope,
        'people_departments',
        {
          filter: {
            _and: [{ departments: { _eq: departmentId } }, { people: { _eq: personId } }],
          },
          fields: ['id', 'status'],
          limit: 1,
        },
      ).catch(() => null)
      const row = link?.data?.[0]
      if (row && row.status !== 'active') {
        await updateItem(event, scope, 'people_departments', String(row.id), {
          status: 'active',
          role: 'member',
        })
        linked += 1
      } else if (!row) {
        await createItem(event, scope, 'people_departments', {
          departments: departmentId,
          people: personId,
          role: 'member',
          joined_at: now,
          status: 'active',
        })
        linked += 1
      } else {
        skipped += 1
      }
    }
    results.push({ unit: unit.name, code: unit.code, departmentId, linked, skipped })
  }

  // Tag vocabulary: register the five unit names as governed tags.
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
