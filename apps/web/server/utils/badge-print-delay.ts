/**
 * Room-dependent badge print pacing (AFC-1476 Dec 2026).
 *
 * Participants who asked for a room at check-in should not have their badge
 * printed until a room is allocated and a short settle window has passed, so
 * the room name/code makes it onto the label. Day attendees (no room needed
 * at check-in) are never held.
 */
export const BADGE_ROOM_ALLOCATION_DELAY_MS = 5000

export function badgeRoomPrintReadyAt(
  allocatedAt: string | null | undefined,
): number | null {
  if (!allocatedAt) return null
  const allocatedMs = Date.parse(allocatedAt)
  if (!Number.isFinite(allocatedMs)) return null
  return allocatedMs + BADGE_ROOM_ALLOCATION_DELAY_MS
}

export function isBadgeRoomPrintReady(
  allocatedAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  const readyAt = badgeRoomPrintReadyAt(allocatedAt)
  return readyAt !== null && nowMs >= readyAt
}
