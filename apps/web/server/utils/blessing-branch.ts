import type { H3Event } from 'h3'
import { findScopedItem, resolveBranch, type PortalScope } from './portal'

/**
 * Branch resolution for a blessing write.
 *
 * A branch/service blessing still needs a branch. An event blessing may be
 * branchless: use the requested branch, then the event's branch, then null
 * when the event itself is area-wide. The caller rejects null only when no
 * event is present.
 */
export async function resolveBlessingBranch(
  event: H3Event,
  scope: PortalScope,
  requested: string | null | undefined,
  eventId: string | null | undefined,
): Promise<string | null> {
  const branch = resolveBranch(scope, requested, {
    allowAreaWide: Boolean(eventId),
  })
  if (branch) return branch
  if (!eventId) return null
  const row = await findScopedItem<{ branch: string | null }>(
    event,
    scope,
    'events',
    eventId,
    { fields: ['branch'] },
  )
  return row.branch ?? null
}
