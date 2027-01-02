/**
 * Regression contract: Telegram-linked positional officers (Treasurers,
 * Pastors, Ushers, Youth officers) without a Directus user row can open their
 * own embedded portal modules from Telegram, and positional module routes such
 * as Finance are permitted by the member route guard.
 *
 * Run: node --test tests/web/20270102-batch175-positional-telegram-portal.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('batch 175 — positional Telegram portal session without a login', () => {
  it('falls back to a person-scoped session when the linked positional account has no Directus user', () => {
    const route = codeOf('apps/web/server/api/telegram/mini/portal-session.post.ts')
    assert.match(route, /access\.userId/)
    assert.match(route, /telegram_portal_login_missing/)
    assert.match(route, /const hasPositionalAccess = Boolean\(/)
    assert.match(route, /access\.scope\.positionalAccess\?\.grants\.length/)
    assert.match(route, /issueTelegramPersonPortalSession/)
    assert.match(route, /personId: String\(access\.personId\)/)
    const bridge = codeOf('apps/web/server/utils/telegram-portal-session.ts')
    assert.match(bridge, /export async function issueTelegramPersonPortalSession/)
    assert.match(bridge, /\/items\/people\/\$\{encodeURIComponent\(input\.personId\)\}/)
    assert.match(bridge, /statusMessage: 'The linked person record is not active'/)
    assert.match(bridge, /telegram_person_inactive/)
    assert.match(bridge, /staffRole: 'none'/)
    assert.match(bridge, /staffRoles: \['none'\]/)
    assert.match(bridge, /personId: input\.personId/)
    assert.match(bridge, /resolvePersonScopeHints\(/)
    assert.match(bridge, /async function sealTelegramPortalSession/)
    assert.match(bridge, /accessToken: STUB_ACCESS_TOKEN/)
    assert.match(bridge, /8 \* 60 \* 60 \* 1000/)
  })

  it('exposes configured positional module paths and allows them in the member route guard', () => {
    const shared = codeOf('packages/shared/src/permissions.ts')
    assert.match(shared, /positionalPaths\?: string\[\]/)
    const permissions = codeOf('apps/web/server/api/me/permissions.get.ts')
    assert.match(
      permissions,
      /import \{ positionalModuleLinks \} from '\.\.\/\.\.\/utils\/positional-module-links'/,
    )
    assert.match(permissions, /const POSITIONAL_NAV_GROUPS: Record<string, string\[\]>/)
    assert.match(permissions, /Attendance: \['reports'\]/)
    assert.match(permissions, /function positionalRoutePaths\(/)
    assert.match(permissions, /for \(const item of NAVIGATION\)/)
    assert.match(
      permissions,
      /const positionalPaths = positionalRoutePaths\(positional, grants\)/,
    )
    assert.match(permissions, /positionalPaths,/)
    const composable = codeOf('apps/web/composables/usePermissions.ts')
    assert.match(composable, /const positionalPaths = computed/)
    assert.match(composable, /positionalPaths,/)
    const layout = codeOf('apps/web/layouts/default.vue')
    assert.match(layout, /positionalPaths: permissions\.positionalPaths\.value/)
    const guard = codeOf('apps/web/utils/positional-modules.ts')
    assert.match(guard, /\| 'positionalPaths'/)
    assert.match(guard, /const permittedPaths = capabilities\.positionalPaths \?\? \[\]/)
    assert.match(guard, /const base = allowed\.split\('\?'\)\[0\] \?\? '\/'/)
    assert.match(guard, /return clean === base \|\| clean\.startsWith\(`\$\{base\}\/`\)/)
  })

  it('keeps member-only secretary/usher accounts from getting shared-grant Youth document tiles', () => {
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /const memberOnlyAccount =\s*\n\s*!access\.isPastorLeader/)
    assert.match(sections, /if \(memberOnlyAccount\) return \[\]/)
  })

  it('does not bounce Telegram-embedded module pages to member profile completion', () => {
    const middleware = codeOf('apps/web/middleware/auth.global.ts')
    assert.match(middleware, /const embeddedTelegram = to\.query\.embed === 'telegram'/)
    assert.match(
      middleware,
      /auth\.profileStatus\.value\?\.missing_fields\?\.length &&\s*to\.path !== '\/member\/profile' &&\s*!embeddedTelegram/,
    )
  })
})
