/**
 * AFC-1476 Dec 2026 batch 27 contract:
 * - Portal modules opened from the Telegram dashboard run inside an embedded
 *   in-Telegram module view (iframe) with a verified Telegram-to-portal session
 *   bridge, instead of navigating to external links.
 * - The embedded layout hides the staff sidebar/header so module pages feel
 *   like the native mini-app screens.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('Telegram modules run inside the mini app', () => {
  it('serves a verified Telegram session bridge for embedded portal modules', () => {
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/telegram/mini/portal-session.post.ts'),
      ),
    )
    const route = codeOf('apps/web/server/api/telegram/mini/portal-session.post.ts')
    assert.match(route, /verifyTelegramMiniRequest\(event\)/)
    assert.match(route, /resolveTelegramMiniAccess\(event, chatId\)/)
    assert.match(route, /access\.userId/)
    assert.match(route, /telegram_portal_login_missing/)
    assert.match(route, /issueTelegramPortalSession/)
    assert.match(route, /no-store/)
    const bridge = codeOf('apps/web/server/utils/telegram-portal-session.ts')
    assert.match(bridge, /export async function issueTelegramPortalSession/)
    assert.match(bridge, /writeSession\(event, \{/)
    assert.match(bridge, /accessToken: STUB_ACCESS_TOKEN/)
    assert.match(bridge, /userStaffRoles/)
    assert.match(bridge, /resolvePersonScopeHints/)
    assert.match(bridge, /8 \* 60 \* 60 \* 1000/)
  })

  it('opens module tiles in an embedded iframe view instead of an external link', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /const embeddedModule = ref/)
    assert.match(app, /const embeddedUrl = computed/)
    assert.match(app, /embed=telegram/)
    assert.match(app, /async function openPortal\(path: string, title = 'Module'\)/)
    assert.match(app, /postMini\('\/api\/telegram\/mini\/portal-session', \{\}\)/)
    assert.match(app, /<iframe/)
    assert.match(app, /:src="embeddedUrl"/)
    assert.match(app, /embeddedFrameKey/)
    assert.match(app, /closeEmbeddedModule\(\)/)
    assert.match(app, /retryEmbeddedModule\(\)/)
    assert.match(app, /openPortal\(tile\.to, tile\.label\)/)
    assert.doesNotMatch(app, /window\.location\.assign\(url\)/)
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /inside Telegram/)
  })

  it('hides the staff shell when a portal module is embedded in the Telegram mini app', () => {
    const layout = codeOf('apps/web/layouts/default.vue')
    assert.match(layout, /const inIframe = ref\(false\)/)
    assert.match(layout, /window\.self !== window\.top/)
    assert.match(layout, /route\.query\.embed === 'telegram'/)
    assert.match(layout, /const embeddedTelegram = computed/)
    assert.match(layout, /<div\s+v-if="embeddedTelegram"/)
    assert.match(layout, /<main id="main-content" tabindex="-1" class="min-w-0 p-3 sm:p-4">/)
    assert.match(layout, /<div\s+v-else\s+class="min-h-screen lg:flex"/)
    const memberLayout = codeOf('apps/web/layouts/member.vue')
    assert.match(memberLayout, /route\.query\.embed === 'telegram'/)
    assert.match(memberLayout, /<div\s+v-if="embeddedTelegram"/)
  })
})
