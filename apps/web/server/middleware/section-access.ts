import { canSection, getPortalScope } from '../utils/portal'
import { readSession } from '../utils/session'

/**
 * Group-level section guard for the youth/campus API prefixes (Dec 2026).
 *
 * Most youth routes already gate on youth_profiles (which can() checks against
 * the youth section), but the tracker endpoints also read people/campus tables
 * directly. This middleware closes those long-tail routes so a role whose
 * Youth section is blocked cannot read them by calling the URL directly.
 * Telegram mini routes authenticate with initData, not a cookie, and enforce
 * the same gate through resolveTelegramMiniAccess.can* flags.
 */
const PREFIX_SECTIONS: ReadonlyArray<readonly [string, string]> = [
  ['/api/youth', 'youth'],
  ['/api/campus', 'youth'],
  ['/api/celebrations', 'youth'],
]

export default defineEventHandler(async (event) => {
  const path = String(event.path ?? '').split('?')[0] ?? ''
  const match = PREFIX_SECTIONS.find(
    ([prefix]) => path === prefix || path.startsWith(`${prefix}/`),
  )
  if (!match) return
  const session = await readSession(event)
  if (!session) return
  const scope = await getPortalScope(event)
  if (canSection(scope, match[1])) return
  throw createError({
    statusCode: 403,
    statusMessage: `Your role cannot view the ${match[1]} section`,
    data: { code: 'section_forbidden', section: match[1] },
  })
})
