import {
  toProperName,
  departmentGroupCreateSchema,
  departmentMinistryCreateSchema,
  normalizePersonTags,
} from '@afc/shared'
import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import { isUniqueViolation } from '../../utils/event-invites'
import { syncLeadershipFromDepartment } from '../../utils/leadership-sync'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  requireZoneInScope,
  scopeZoneIds,
  throwValidation,
  updateItem,
} from '../../utils/portal'

/**
 * POST /api/departments — create a group or ministry unit (UX round 4).
 *
 * Groups (AFC-758): staff-created, branch-based (board Dec 2026 — Groups 1-4
 * belong to Oke Aro Branch; the branch's area is denormalised for rollup).
 * Ministries: the board-shaped §2.2 types, creatable once by the area team
 * and editable freely after; they may be placed at branch, zone or area level.
 * Both link an optional leader as a junction leader row in the same request.
 * Failures carry { code, fields }, never a bare 500.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (scope.positionalOnly) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot create departments or groups',
      data: { code: 'positional_department_forbidden' },
    })
  }
  requireCan(scope, 'departments', 'create')

  const raw = await readBody(event)
  const kind =
    raw && typeof raw === 'object' && 'department_type' in (raw as object)
      ? String((raw as Record<string, unknown>).department_type)
      : 'group'
  const isMinistry = kind !== 'group'
  const parsed = isMinistry
    ? departmentMinistryCreateSchema.safeParse(raw)
    : departmentGroupCreateSchema.safeParse(raw)
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const area = form.area
    ? await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        'areas',
        String(form.area),
        {
          fields: ['id'],
        },
      ).catch(() => null)
    : null
  // Placement (Dec 2026): branch-based rows denormalise zone+area from
  // the branch (so zone/area lists roll them up); area-wide rows carry
  // area only. Groups may be either; one of branch/area must resolve.
  let branch: string | null = null
  let zone: string | null = null
  let placedArea: string | null = area ? String(form.area) : null
  const wantedBranch = (form as { branch?: string | null }).branch
  if (wantedBranch) {
    const row = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'branches',
      String(wantedBranch),
      { fields: ['id', 'zone', 'area'] },
    ).catch(() => null)
    if (!row) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: {
          code: 'branch_out_of_scope',
          fields: { branch: 'Choose a branch you can see' },
        },
      })
    }
    branch = String(row.id)
    // Single-scope invariant: branch rows carry area denorm only; zone
    // rollup happens in the list query (branch ∈ zone's branches).
    zone = null
    placedArea = row.area ? String(row.area) : placedArea
  } else if ((form as { zone?: string | null }).zone) {
    const wantedZone = String((form as { zone?: string | null }).zone)
    await requireZoneInScope(scope, wantedZone, await scopeZoneIds(event, scope))
    const row = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'zones',
      wantedZone,
      { fields: ['id', 'area'] },
    ).catch(() => null)
    if (!row) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That zone is outside your scope',
        data: {
          code: 'zone_out_of_scope',
          fields: { zone: 'Choose a zone you can see' },
        },
      })
    }
    zone = String(row.id)
    placedArea = row.area ? String(row.area) : placedArea
  } else if (!isMinistry && !area) {
    if (!branch) {
      // Groups are branch-based (board Dec 2026): a group belongs to one
      // branch even though its area denormalisation lets zone/area lists
      // roll it up.
      throw createError({
        statusCode: 422,
        statusMessage: 'Groups are branch-based — choose a branch',
        data: {
          code: 'group_branch_required',
          fields: { branch: 'Choose the branch this group belongs to' },
        },
      })
    }
  }
  if (!isMinistry && !branch) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Groups are branch-based — choose a branch',
      data: {
        code: 'group_branch_required',
        fields: { branch: 'Choose the branch this group belongs to' },
      },
    })
  }

  // Parent link (0167): optional level-above department, rank-checked.
  let parentDepartment: string | null = null
  const wantedParent = (form as { parent_department?: string | null }).parent_department
  if (wantedParent) {
    const parent = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'departments',
      String(wantedParent),
      { fields: ['id', 'branch', 'zone', 'area'] },
    ).catch(() => null)
    if (!parent) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That parent department is outside your scope',
        data: {
          code: 'parent_out_of_scope',
          fields: { parent_department: 'Choose a department you can see' },
        },
      })
    }
    const rankOf = (r: { branch?: unknown; zone?: unknown; area?: unknown }) =>
      r.branch ? 0 : r.zone ? 1 : 2
    const childRank = branch ? 0 : zone ? 1 : 2
    if (rankOf(parent) <= childRank) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'The parent department must be at a higher level (zone above branch, area above zone)',
        data: {
          code: 'parent_level_invalid',
          fields: { parent_department: 'Pick a zone or area department above this one' },
        },
      })
    }
    parentDepartment = String(wantedParent)
  }

  let created: Record<string, unknown>
  try {
    created = await createItem<Record<string, unknown>>(event, scope, 'departments', {
      name: toProperName(form.name),
      code: form.code,
      department_type: isMinistry
        ? (form as { department_type: string }).department_type
        : 'group',
      branch,
      zone,
      area: placedArea,
      parent_department: parentDepartment,
      leader_person: (form as { leader_person?: string | null }).leader_person ?? null,
      description: ((form as { description?: string | null }).description ?? null) as
        string | null,
      status: 'active',
    })
  } catch (cause) {
    const error = cause as {
      statusCode?: number
      statusMessage?: string
    }
    // AFC-766: staging Directus answers a duplicate code with a 400 unique
    // failure ('Value ... has to be unique', extensions code
    // RECORD_NOT_UNIQUE) rather than 409, so the original matcher
    // (statusCode 409 or 'departments_code_key') never fired and the raw
    // passthrough leaked. Reuse the canonical isUniqueViolation() detector
    // so there is one abstraction for unique detection — anything else
    // rethrows (fail closed).
    if (
      error.statusCode === 409 ||
      String(error.statusMessage ?? '').includes('departments_code_key') ||
      isUniqueViolation(cause)
    ) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That group code is already in use',
        data: { code: 'conflict', fields: { code: 'Pick a unique group code' } },
      })
    }
    throw cause
  }

  const departmentId = String(created.id)
  if (form.leader_person) {
    const leaderPerson = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      form.leader_person,
      { fields: ['id', 'branch'] },
    )
    const leaderBranch =
      branch ?? (leaderPerson.branch ? String(leaderPerson.branch) : null)
    const existing = await listItems<Record<string, unknown>>(
      event,
      scope,
      'people_departments',
      {
        filter: {
          _and: [
            { departments: { _eq: departmentId } },
            { people: { _eq: form.leader_person } },
          ],
        },
        fields: ['id', 'status'],
        limit: 1,
      },
    )
    const row = existing.data[0]
    if (row && row.status !== 'active') {
      await updateItem(event, scope, 'people_departments', String(row.id), {
        status: 'active',
        role: 'leader',
        branch: leaderBranch,
        zone,
      })
    } else if (!row) {
      await createItem(event, scope, 'people_departments', {
        departments: departmentId,
        people: form.leader_person,
        role: 'leader',
        joined_at: new Date().toISOString().slice(0, 10),
        status: 'active',
        branch: leaderBranch,
        zone,
      })
    }
    await syncLeadershipFromDepartment(
      event,
      scope,
      departmentId,
      form.leader_person,
    ).catch(() => {})
  }

  // Tag Manager auto-tag: a new group registers its name as a governed
  // tag so it can be applied to people. Best-effort and idempotent — a
  // department must never fail to create because the vocabulary write did.
  try {
    const [tagName] = normalizePersonTags(form.name)
    if (tagName) {
      const adminToken = await directusAdminToken(event)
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
    /* Vocabulary write failed; the department itself is already created. */
  }

  return { data: { ...created, id: departmentId } }
})
