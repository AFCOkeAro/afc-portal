import {
  ACCESS_SECTIONS,
  isMemberOnlyStaffRoles,
  readableCollections,
  sectionsForCollection,
  sortGrants,
  userStaffRoles,
  writableCollections,
  type CapabilitiesPayload,
  type Grant,
  type StaffRole,
} from '@afc/shared'
import {
  capabilitiesForRole,
  grantsForRole,
  hiddenFieldsForRoles,
} from '@afc/shared/role-matrix'
import { requireSession } from '../../utils/session'
import { intersectGrants } from '../../utils/impersonation'
import { resolveLiveUserScope, scopeHasValues } from '../../utils/person-scope'
import { directusAdminToken } from '../../utils/directus-admin'
import { resolvePositionalAccess } from '../../utils/position-modules'
import { positionalModuleLinks } from '../../utils/positional-module-links'
import { loadOrganiserContext } from '../../utils/organiser'
import {
  applyOverrides,
  customGrantsForRole,
  isBuiltInRole,
  overridesForRole,
  type RoleOverride,
} from '../../utils/custom-grants'
import { sectionAllowedForRoles } from '../../utils/section-access'
import {
  applyUserPermissionExceptions,
  loadUserPermissionExceptions,
} from '../../utils/permission-exceptions'

/**
 * GET /api/me/permissions
 *
 * Capabilities for the signed-in user. Multi-role accounts (staff_roles array)
 * receive the union of every assigned role's grants, with each role's
 * overrides applied first. The primary staffRole remains the fallback for
 * legacy single-role sessions. Impersonation intersects with the actor.
 */
export default defineEventHandler(async (event): Promise<CapabilitiesPayload> => {
  const { session, impersonatedBy } = await requireSession(event)
  const roles = userStaffRoles(session.user) as StaffRole[]
  const primaryRole = session.user.staffRole
  const payload = capabilitiesForRole({
    staffRole: primaryRole,
    branchId: session.user.branchId,
    zoneId: session.user.zoneId ?? null,
    zoneIds: session.user.zoneIds ?? [],
    areaId: session.user.areaId ?? null,
  })

  let scoped =
    roles.some((role) => role === 'area_admin' || role === 'super_admin') ||
    session.user.branchId !== null ||
    (session.user.zoneId ?? null) !== null ||
    (session.user.zoneIds ?? []).length > 0 ||
    (typeof session.user.areaId === 'string' && session.user.areaId.length > 0)
  if (!scoped) {
    const live = await resolveLiveUserScope(event, session.user).catch(() => null)
    if (live && scopeHasValues(live)) scoped = true
  }
  const positionalToken =
    (await directusAdminToken(event).catch(() => '')) ||
    String(useRuntimeConfig(event).directusServerToken ?? '')
  const positional = session.user.personId
    ? await resolvePositionalAccess(event, positionalToken, session.user.personId).catch(
        () => null,
      )
    : null
  if (positional?.grants.length) scoped = true

  let grants: Grant[]
  const merged = new Map<string, Grant>()
  const allOverrides: RoleOverride[] = []
  const customGrantsAll: Grant[] = []
  for (const role of roles) {
    if (String(role) === 'none') continue
    const overrides = await overridesForRole(event, String(role)).catch(() => [])
    allOverrides.push(...overrides)
    let roleGrants: Grant[]
    if (isBuiltInRole(String(role))) {
      roleGrants = grantsForRole(role)
    } else {
      const custom: Grant[] = await customGrantsForRole(event, String(role)).catch(
        () => [] as Grant[],
      )
      customGrantsAll.push(...custom)
      roleGrants = applyOverrides(custom, overrides)
    }
    if (isBuiltInRole(String(role))) {
      roleGrants = applyOverrides(roleGrants, overrides)
    }
    for (const grant of roleGrants) {
      merged.set(`${grant.collection}:${grant.action}`, grant)
    }
  }
  for (const grant of positional?.grants ?? []) {
    customGrantsAll.push(grant)
    merged.set(`${grant.collection}:${grant.action}`, grant)
  }
  const userExceptions = await loadUserPermissionExceptions(event, session.user.id).catch(
    () => [],
  )
  const grantsBeforeSections =
    userExceptions.length > 0
      ? applyUserPermissionExceptions([...merged.values()], userExceptions)
      : [...merged.values()]
  // Group-level section gates: filter denied-section collections out of the
  // capability list so navigation/pages hide as a unit, and report the map
  // for callers that want to check a section directly.
  const sections: Record<string, boolean> = {}
  for (const section of ACCESS_SECTIONS) {
    sections[section.key] = sectionAllowedForRoles(
      section.key,
      roles.map(String),
      allOverrides,
      { customGrants: customGrantsAll },
    )
  }
  const positionalOnly =
    isMemberOnlyStaffRoles(roles.map(String)) && Boolean(session.user.personId)
  if (positionalOnly) {
    grants = sortGrants(grantsBeforeSections).filter((grant) =>
      sectionsForCollection(grant.collection).every((key) => sections[key] !== false),
    )
  } else if (!scoped) {
    grants = []
  } else {
    grants = sortGrants(grantsBeforeSections).filter((grant) =>
      sectionsForCollection(grant.collection).every((key) => sections[key] !== false),
    )
  }
  const positionalAccess = Boolean(positional?.grants.length)
  const youthModules = positional?.youthModules ?? []
  const departmentModules = Object.fromEntries(
    (positional?.departments ?? []).map((entry) => [entry.id, entry.modules]),
  )
  const pastoralDepartmentView = positional?.pastoralDepartmentView === true
  const positionalPaths = positional
    ? [
        ...new Set(
          positionalModuleLinks(positional).map((link) => link.to.split('?')[0] ?? '/'),
        ),
      ]
    : []
  payload.grants = grants
  payload.grants = applyOverrides(payload.grants, [])
  payload.sections = sections

  // Organiser workspace discovery: accounts without the events module can
  // still be collaborators (or youth officers seeing their scoped events).
  let organiser = false
  if (
    roles.length > 0 &&
    !grants.some((grant) => grant.collection === 'events' && grant.action === 'read')
  ) {
    try {
      organiser = (await loadOrganiserContext(event)).assignments.size > 0
    } catch {
      organiser = false
    }
  }

  // Ensure a single-role payload still exposes the same fields as before.
  const hiddenFields = hiddenFieldsForRoles(roles)

  if (impersonatedBy) {
    const actorRoles = userStaffRoles({
      staffRole: impersonatedBy.actorRole as string,
    })
    const actorGrants = actorRoles.flatMap((role) => grantsForRole(role))
    const effective = intersectGrants(actorGrants, payload.grants)
    return {
      grants: sortGrants(effective),
      readable: readableCollections(effective),
      writable: writableCollections(effective),
      hiddenFields,
      scoped,
      sections,
      organiser,
      positionalAccess,
      positionalOnly,
      youthModules,
      departmentModules,
      pastoralDepartmentView,
      positionalPaths,
    }
  }

  return {
    grants: payload.grants,
    readable: readableCollections(payload.grants),
    writable: writableCollections(payload.grants),
    hiddenFields,
    scoped,
    sections,
    organiser,
    positionalAccess,
    positionalOnly,
    youthModules,
    departmentModules,
    pastoralDepartmentView,
    positionalPaths,
  }
})
