/**
 * Resource access classes (0099). Managers (event_resources update) see every
 * row; everyone else sees public/staff rows and the role-limited rows their
 * own staff role is named in. The public feed never calls this: it queries
 * visibility = 'public' directly.
 */
export function resourceVisibleTo(
  row: { visibility?: unknown; allowed_roles?: unknown },
  role: string,
  canManage: boolean,
): boolean {
  if (canManage) return true
  const visibility = String(row.visibility ?? 'public')
  if (visibility === 'public' || visibility === 'staff') return true
  if (visibility === 'roles') {
    return (
      Array.isArray(row.allowed_roles) && row.allowed_roles.map(String).includes(role)
    )
  }
  return false
}
