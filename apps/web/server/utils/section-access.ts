import { ACCESS_SECTIONS, STAFF_ROLES, type StaffRole } from '@afc/shared'
import type { RoleOverride } from './custom-grants'

/**
 * Section-level access helpers (board request Dec 2026).
 *
 * A section override is stored in role_grant_overrides under the synthetic
 * collection `section:<key>` with action `read`, so it reuses the existing
 * deny-wins override cache and admin audit trail. `grant` restores the
 * section even where it is denied by default; `revoke` hides it even where
 * the role matrix grants its collections. When no override exists, the
 * defaults below apply: Youth is hidden for branch/zone pastors until they
 * are explicitly granted it (or hold another role that grants it).
 */
export const SECTION_OVERRIDE_PREFIX = 'section:'

const DEFAULT_DENIED_ROLES: Readonly<Record<string, readonly string[]>> = {
  youth: ['branch_admin', 'zone_admin'],
}

export function sectionOverrideCollection(sectionKey: string): string {
  return `${SECTION_OVERRIDE_PREFIX}${sectionKey}`
}

export function isSectionOverride(entry: { collection: string }): boolean {
  return entry.collection.startsWith(SECTION_OVERRIDE_PREFIX)
}

export function sectionOverrideEffect(
  sectionKey: string,
  overrides: readonly Pick<RoleOverride, 'collection' | 'action' | 'effect'>[],
): 'grant' | 'revoke' | null {
  const collection = sectionOverrideCollection(sectionKey)
  const matches = overrides.filter(
    (entry) => entry.collection === collection && entry.action === 'read',
  )
  if (matches.some((entry) => entry.effect === 'revoke')) return 'revoke'
  if (matches.some((entry) => entry.effect === 'grant')) return 'grant'
  return null
}

export function sectionDefaultAllowed(
  sectionKey: string,
  roles: readonly (StaffRole | string)[],
): boolean {
  if (!ACCESS_SECTIONS.some((section) => section.key === sectionKey)) return true
  const denied = DEFAULT_DENIED_ROLES[sectionKey]
  if (!denied || denied.length === 0) return true
  if (roles.length === 0) return true
  return roles.some((role) => !denied.includes(String(role)))
}

const BUILT_IN_ROLE_KEYS = new Set<string>(STAFF_ROLES)

export function sectionAllowedForRoles(
  sectionKey: string,
  roles: readonly (StaffRole | string)[],
  overrides: readonly Pick<RoleOverride, 'collection' | 'action' | 'effect'>[],
  options: {
    /** Directus-derived grants held by the user's custom roles. */
    customGrants?: readonly { collection: string; action: string }[]
  } = {},
): boolean {
  const effect = sectionOverrideEffect(sectionKey, overrides)
  if (effect === 'revoke') return false
  if (effect === 'grant') return true
  const denied = DEFAULT_DENIED_ROLES[sectionKey] ?? []
  if (denied.length === 0) return true
  if (!roles.some((role) => denied.includes(String(role)))) return true
  // A second built-in role outside the default-deny set (area admin,
  // super admin, department leader, volunteer…) carries its own matrix
  // access, so it wins over the pastor default.
  if (
    roles.some(
      (role) => BUILT_IN_ROLE_KEYS.has(String(role)) && !denied.includes(String(role)),
    )
  ) {
    return true
  }
  // A custom role explicitly granted a collection in this section (e.g.
  // "Youth Access") also counts as an explicit grant.
  const section = ACCESS_SECTIONS.find((entry) => entry.key === sectionKey)
  if (!section) return false
  const owned = new Set(section.collections)
  return (options.customGrants ?? []).some((grant) => owned.has(grant.collection))
}

/** True when the role list may see the section by default (no overrides). */
export function sectionDefaultDeniedRoles(sectionKey: string): readonly string[] {
  return DEFAULT_DENIED_ROLES[sectionKey] ?? []
}
