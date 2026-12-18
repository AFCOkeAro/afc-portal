import {
  isMemberOnlyStaffRoles,
  readableCollections,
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
import {
  applyOverrides,
  customGrantsForRole,
  isBuiltInRole,
  overridesForRole,
} from '../../utils/custom-grants'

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
  })

  const scoped =
    roles.some((role) => role === 'area_admin' || role === 'super_admin') ||
    session.user.branchId !== null ||
    (session.user.zoneId ?? null) !== null ||
    (session.user.zoneIds ?? []).length > 0

  let grants: Grant[]
  const merged = new Map<string, Grant>()
  for (const role of roles) {
    if (String(role) === 'none') continue
    const overrides = await overridesForRole(event, String(role)).catch(() => [])
    let roleGrants: Grant[]
    if (isBuiltInRole(String(role))) {
      roleGrants = grantsForRole(role)
    } else {
      const custom: Grant[] = await customGrantsForRole(event, String(role)).catch(
        () => [] as Grant[],
      )
      roleGrants = applyOverrides(custom, overrides)
    }
    if (isBuiltInRole(String(role))) {
      roleGrants = applyOverrides(roleGrants, overrides)
    }
    for (const grant of roleGrants) {
      merged.set(`${grant.collection}:${grant.action}`, grant)
    }
  }
  if (
    roles.length > 0 &&
    isMemberOnlyStaffRoles(roles.map(String)) &&
    session.user.personId
  ) {
    grants = []
  } else if (!scoped) {
    grants = []
  } else {
    grants = sortGrants([...merged.values()])
  }
  payload.grants = grants
  payload.grants = applyOverrides(payload.grants, [])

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
    }
  }

  return {
    grants: payload.grants,
    readable: readableCollections(payload.grants),
    writable: writableCollections(payload.grants),
    hiddenFields,
    scoped,
  }
})
