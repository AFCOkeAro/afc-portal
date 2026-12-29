/**
 * Leave-day helper (Dec 2026 update of AFC-854/AFC-1058).
 *
 * Pure, no I/O: leave days count every calendar day from start through end
 * inclusive — weekends and public holidays are included, matching the board
 * direction that leave days include holidays and weekends, calculated.
 */

function isoToDayNumber(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const time = new Date(`${iso}T12:00:00Z`).getTime()
  if (Number.isNaN(time)) return null
  return Math.floor(time / 86400000)
}

/**
 * Inclusive calendar-day count between two ISO dates (start..end, including
 * weekends and public holidays — calculated as end - start + 1). Returns
 * null when either date is invalid or end precedes start.
 */
export function workingDaysBetween(startISO: string, endISO: string): number | null {
  const start = isoToDayNumber(startISO)
  const end = isoToDayNumber(endISO)
  if (start === null || end === null || end < start) return null
  return end - start + 1
}

/**
 * Role-based leave entitlements (church calendar).
 * Overseer (area/super admin): 8 weeks (56 days)
 * Zonal pastor (zone admin): 4 weeks (28 days)
 * Pastor (branch admin): 2 weeks (14 days)
 */
export const LEAVE_ENTITLEMENTS: Record<string, number> = {
  super_admin: 56,
  area_admin: 56,
  zone_admin: 28,
  branch_admin: 14,
  department_leader: 14,
}

export function leaveEntitlementForRole(role: string): number {
  return LEAVE_ENTITLEMENTS[role] ?? 14
}
