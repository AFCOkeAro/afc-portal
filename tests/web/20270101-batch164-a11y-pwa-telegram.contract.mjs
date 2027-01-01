/**
 * Batch 164 contract — accessibility, mobile/PWA and Telegram UX.
 *
 * Run: node --test tests/web/20270101-batch164-a11y-pwa-telegram.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

describe('batch 164 — shell accessibility', () => {
  it('sets document titles from the shared page header', () => {
    const src = codeOf('apps/web/components/PageHeader.vue')
    assert.match(src, /useHead\(\{/)
    assert.match(src, /title: computed\(\(\) => props\.title\)/)
  })

  it('adds a skip link, main landmark target and accessible mobile drawer', () => {
    const layout = codeOf('apps/web/layouts/default.vue')
    assert.match(layout, /Skip to main content/)
    assert.match(layout, /href="#main-content"/)
    assert.match(layout, /<main id="main-content" tabindex="-1"/)
    assert.match(layout, /portal-mobile-drawer/)
    assert.match(layout, /:role="mobileOpen \? 'dialog' : undefined"/)
    assert.match(layout, /:aria-modal="mobileOpen \? 'true' : undefined"/)
    assert.match(layout, /invisible -translate-x-full lg:visible lg:translate-x-0/)
    assert.match(layout, /event\.key !== 'Tab'/)
    assert.match(layout, /drawerClose\.value\?\.focus\(\)/)
    assert.match(layout, /menuToggle\.value\?\.focus\(\)/)
    const sectionNav = codeOf('apps/web/components/SectionNav.vue')
    assert.match(sectionNav, /href="#main-content"/)
    assert.doesNotMatch(sectionNav, /#main-profile-content/)
  })

  it('fixes SortableTh usage and announces sort direction', () => {
    const th = codeOf('apps/web/components/SortableTh.vue')
    assert.match(th, /:aria-sort=/)
    assert.match(th, /currently \$\{sortDir === 'asc' \? 'ascending' : 'descending'\}/)
    for (const rel of [
      'apps/web/pages/people/index.vue',
      'apps/web/pages/visitors/index.vue',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /column-key="/, `${rel} uses column-key`)
      assert.match(src, /:sort-key="sortKey"/, `${rel} passes active sort key`)
      assert.match(src, /:sort-dir="sortDir"/, `${rel} passes sort direction`)
      assert.doesNotMatch(
        src,
        /:active-key="sortKey"/,
        `${rel} drops stale active-key prop`,
      )
    }
  })

  it('surfaces notification load failures instead of claiming all caught up', () => {
    const bell = codeOf('apps/web/components/NotificationBell.vue')
    assert.match(bell, /failedSections/)
    assert.match(bell, /Could not load: \$\{failedSections\.join\(', '\)\}\./)
    assert.match(bell, /label="Retry"/)
    assert.match(bell, /'Notifications, new items'/)
    assert.match(bell, /role="status"/)
  })
})

describe('batch 164 — update banner and offline/PWA', () => {
  it('pauses update reload on dirty forms and allows dismissing the banner', () => {
    const layout = codeOf('apps/web/layouts/default.vue')
    assert.match(layout, /hasUnsavedEdits/)
    assert.match(layout, /reloadPaused/)
    assert.match(layout, /updateDismissed/)
    assert.match(layout, /Auto-refresh is paused while you have unsaved changes/)
    assert.match(layout, /afc-update-banner/)
    assert.match(layout, /role="status"/)
  })

  it('fixes PWA metadata, cache validation and safe-area CSS', () => {
    const cfg = codeOf('apps/web/nuxt.config.ts')
    assert.match(cfg, /viewport-fit=cover/)
    assert.match(cfg, /content: '#182f50'/)
    assert.doesNotMatch(cfg, /#052e16/)
    const manifest = JSON.parse(read('apps/web/public/manifest.webmanifest'))
    assert.equal(manifest.theme_color, '#182f50')
    assert.equal(manifest.background_color, '#182f50')
    assert.equal(manifest.orientation, 'any')
    assert.doesNotMatch(manifest.description, /staging workspace/)
    assert.match(read('apps/web/public/browserconfig.xml'), /#182f50/)
    const sw = read('apps/web/public/pwa-sw.js')
    assert.match(sw, /const VERSION = 'afc-portal-v3'/)
    assert.match(sw, /function isUsableResponse/)
    assert.match(sw, /response\.ok/)
    assert.match(sw, /warmCoreCache/)
    assert.ok(!existsSync(path.join(root, 'apps/web/public/sw.js')))
    assert.match(read('apps/web/plugins/pwa.client.ts'), /pwa-sw\.js\?v=3/)
    const css = read('apps/web/assets/css/main.css')
    assert.match(css, /\.afc-app-header/)
    assert.match(css, /safe-area-inset-top/)
    assert.match(css, /safe-area-inset-bottom/)
    assert.match(css, /\.afc-update-banner/)
    assert.match(css, /\.afc-telegram-shell/)
  })

  it('uses truthful offline copy', () => {
    const banner = read('apps/web/components/AfcOfflineBanner.vue')
    assert.match(banner, /changes cannot be saved until you reconnect/)
    assert.doesNotMatch(banner, /changes save on this device and sync when reconnected/)
    const offline = read('apps/web/pages/offline.vue')
    assert.match(offline, /may not have been submitted/)
    assert.doesNotMatch(offline, /nothing you submitted is lost on this device/)
  })
})

describe('batch 164 — Telegram mini app UX', () => {
  const app = read('apps/web/pages/telegram/app.vue')

  it('adds Telegram back-button handling and safe-area shell hooks', () => {
    assert.match(app, /interface TelegramBackButton/)
    assert.match(app, /BackButton\?: TelegramBackButton/)
    assert.match(app, /function syncTelegramBackButton/)
    assert.match(app, /function handleTelegramBack/)
    assert.match(app, /onClick\?\.\(handleTelegramBack\)/)
    assert.match(app, /afc-telegram-shell/)
    assert.match(app, /afc-telegram-iframe/)
    assert.match(app, /allow="clipboard-write; camera; geolocation"/)
    assert.match(app, /from-indigo-700 via-indigo-700 to-emerald-700/)
  })

  it('adds held controls and conditional counts to the youth report', () => {
    assert.match(app, /v-model="youthForm\.youth_service_held"/)
    assert.match(app, /v-model="youthForm\.prayer_meeting_held"/)
    assert.match(app, /v-model="youthForm\.outreach_held"/)
    assert.match(app, /v-if="youthForm\.youth_service_held"/)
    assert.match(app, /v-if="youthForm\.prayer_meeting_held"/)
    assert.match(app, /v-if="youthForm\.outreach_held"/)
  })

  it('resets stale report forms, locks submit during load/error and shows feedback near submit', () => {
    assert.match(app, /youthEditingId\.value = ''/)
    assert.match(app, /quarterlyEditingId\.value = ''/)
    assert.match(app, /Retry loading report/)
    assert.match(app, /youthLoading \|\|\s*\n?\s*Boolean\(youthLoadError\)/)
    assert.match(app, /quarterlyLoading \|\|\s*\n?\s*Boolean\(quarterlyLoadError\)/)
    assert.match(app, /role="status"/)
    assert.match(app, /role="alert"/)
  })
})
