/**
 * AFC-1476 Dec 2026 batch 17 contract:
 * - Group-level section access: a role can be blocked from a whole portal/
 *   Telegram group (e.g. Youth for Branch/Zone Admin) unless explicitly
 *   granted; section gates are enforced in can(), /api/me/permissions and
 *   the admin Roles & permissions UI.
 * - Telegram mini app dashboard groups related pages into collapsible
 *   sections (Youth, Usher, Church Office, Events, Worship, Registration)
 *   and only returns/renders tiles the linked role may use.
 * - Badge scanner inside Telegram: registration-assistant roles can scan
 *   badges and check attendees in without creating a kiosk, with every scan
 *   (scanner name/role, attendee, result, time) recorded in event_scan_events.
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
    .replace(/\/\/.*/g, '')

describe('group-level section access (Dec 2026)', () => {
  it('defines access sections and the Youth default for pastors', () => {
    const sections = codeOf('packages/shared/src/sections.ts')
    for (const key of ['youth', 'usher', 'office', 'events', 'worship', 'registration']) {
      assert.match(sections, new RegExp(`key: '${key}'`), key)
    }
    assert.match(sections, /youth_profiles/)
    assert.match(sections, /youth_officers/)
    assert.match(sections, /event_registrations/)
    assert.match(sections, /sectionsForCollection/)
    const access = codeOf('apps/web/server/utils/section-access.ts')
    assert.match(access, /DEFAULT_DENIED_ROLES/)
    assert.match(access, /youth: \['branch_admin', 'zone_admin'\]/)
    assert.match(access, /sectionOverrideCollection/)
    assert.match(access, /sectionAllowedForRoles/)
  })

  it('enforces section gates in can(), capabilities payload and overrides', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /export function canSection/)
    assert.match(portal, /collectionAllowedBySections/)
    assert.match(
      portal,
      /if \(!collectionAllowedBySections\(scope, collection\)\) return false/,
    )
    assert.match(portal, /export function requireSection/)
    const me = codeOf('apps/web/server/api/me/permissions.get.ts')
    assert.match(me, /sectionAllowedForRoles/)
    assert.match(me, /sectionsForCollection\(grant\.collection\)/)
    assert.match(me, /payload\.sections = sections/)
    assert.match(me, /sections,/)
    const custom = codeOf('apps/web/server/utils/custom-grants.ts')
    assert.match(custom, /!o\.collection\.startsWith\('section:'\)/)
    const perms = read('packages/shared/src/permissions.ts')
    assert.match(perms, /sections\?: Record<string, boolean>/)
    const composable = codeOf('apps/web/composables/usePermissions.ts')
    assert.match(composable, /canSection\(sectionKey: string\)/)
    const middleware = codeOf('apps/web/server/middleware/section-access.ts')
    assert.match(middleware, /PREFIX_SECTIONS/)
    assert.match(middleware, /\['\/api\/youth', 'youth'\]/)
    assert.match(middleware, /canSection\(scope, match\[1\]\)/)
  })

  it('admin roles API + UI let super admins allow, block or reset a section', () => {
    const get =
      codeOf('apps/web/server/api/admin/roles/[id]/permissions.get.ts') +
      '\n' +
      codeOf('apps/web/server/utils/role-config.ts')
    assert.match(get, /sectionOverrideEffect/)
    assert.match(get, /default_allowed/)
    assert.match(
      get,
      /return \{ permissions: \[\.\.\.data, \.\.\.revokedRows\], sections \}/,
    )
    assert.match(
      codeOf('apps/web/server/api/admin/roles/[id]/permissions.get.ts'),
      /readRolePermissionState/,
    )
    const post = codeOf('apps/web/server/api/admin/roles/[id]/sections.post.ts')
    assert.match(post, /accessSection\(sectionKey\)/)
    assert.match(post, /requireSuperAdmin/)
    assert.match(post, /writeOverride/)
    assert.match(post, /clearOverride/)
    assert.match(post, /sectionOverrideCollection/)
    const ui = codeOf('apps/web/pages/admin/roles.vue')
    assert.match(ui, /Section access \(group visibility\)/)
    assert.match(ui, /toggleSectionAccess/)
    assert.match(ui, /resetSectionAccess/)
    assert.match(ui, /\/sections/)
  })
})

describe('Telegram mini app grouped dashboard', () => {
  it('catalog groups related pages and filters by section + permission', () => {
    const catalog = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    for (const label of [
      'Youth Report',
      'Coverage',
      'Attendance',
      'Newcomers',
      'Quarterly Report',
      'Feedback',
      'Sunday School',
      'Badge scanner',
    ]) {
      assert.match(catalog, new RegExp(`label: '${label}'`), label)
    }
    assert.match(catalog, /key: 'youth'/)
    assert.match(catalog, /key: 'usher'/)
    assert.match(catalog, /key: 'office'/)
    assert.match(catalog, /key: 'events'/)
    assert.match(catalog, /key: 'worship'/)
    assert.match(catalog, /key: 'registration'/)
    assert.match(catalog, /canSection\(access\.scope, section\.key\)/)
    assert.match(catalog, /tile\.allowed\(access\)/)
  })

  it('mini API returns filtered sections and the scanner permission', () => {
    const mini = codeOf('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /buildMiniSections\(miniAccess\)/)
    assert.match(mini, /canScanBadges: miniAccess\?\.canScanBadges/)
    assert.match(mini, /sections: miniAccess \? buildMiniSections\(miniAccess\) : \[\]/)
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /canScanBadges/)
    assert.match(
      access,
      /can\(scope, 'event_registrations', 'update'\) &&\s*\n?\s*canIgnoringSections\(scope, 'events', 'read'\)/,
    )
    assert.match(access, /canSection\(scope, 'office'\)/)
    assert.match(access, /canSection\(scope, 'events'\)/)
  })

  it('mini app renders collapsible section groups and tile navigation', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /interface MiniSection/)
    assert.match(page, /const sections = computed<MiniSection\[\]>/)
    assert.match(page, /openSections/)
    assert.match(page, /toggleSection\(section\.key\)/)
    assert.match(page, /openTile\(tile\.tab/)
    assert.match(page, /← Dashboard/)
    assert.match(page, /v-for="section in sections"/)
    assert.match(page, /v-for="tile in section\.tiles"/)
    assert.match(page, /activeTab === 'scanner'/)
  })
})

describe('Telegram badge scanner check-in', () => {
  it('adds migration 0240 scan trail with least-privilege grants and metadata', () => {
    const migration = codeOf(
      'services/directus/schema/migrations/20261221_0240_event_scan_events.sql',
    )
    assert.match(migration, /CREATE TABLE IF NOT EXISTS event_scan_events/)
    assert.match(migration, /scanned_by_name text/)
    assert.match(migration, /scanned_by_role text/)
    assert.match(migration, /scanned_at\s+timestamptz NOT NULL DEFAULT now\(\)/)
    assert.match(migration, /result\s+text NOT NULL CHECK/)
    assert.match(migration, /already_checked_in/)
    assert.match(migration, /source\s+text NOT NULL DEFAULT 'telegram'/)
    assert.match(migration, /GRANT SELECT, INSERT ON event_scan_events TO directus_app/)
    assert.match(migration, /REVOKE ALL ON event_scan_events FROM PUBLIC/)
    assert.match(migration, /directus_collections/)
    assert.match(migration, /directus_fields/)
    const down = read(
      'services/directus/schema/migrations/rollback/20261221_0240_event_scan_events.down.sql',
    )
    assert.match(down, /DROP TABLE IF EXISTS event_scan_events/)
    const dbTest = read('tests/db/181_event_scan_events.sql')
    assert.match(dbTest, /has_table_privilege\('directus_app'/)
  })

  it('ships scoped Telegram scanner GET/POST endpoints', () => {
    for (const rel of [
      'apps/web/server/api/telegram/mini/badge-scanner.get.ts',
      'apps/web/server/api/telegram/mini/badge-scanner.post.ts',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /verifyTelegramMiniRequest/, rel)
      assert.match(src, /resolveTelegramMiniAccess/, rel)
      assert.match(src, /canScanBadges/, rel)
    }
    const get = codeOf('apps/web/server/api/telegram/mini/badge-scanner.get.ts')
    assert.match(get, /eventScopeFilter\(access\.scope\)/)
    assert.match(get, /event_scan_events/)
    assert.match(get, /scanned_by_name/)
    assert.match(get, /canAccessPrivateEvent/)
    const post = codeOf('apps/web/server/api/telegram/mini/badge-scanner.post.ts')
    assert.match(post, /resolveCheckIn/)
    assert.match(post, /logEventScan/)
    assert.match(post, /registration_status: 'attended'/)
    assert.match(post, /checked_in_by: scannedBy/)
    assert.match(post, /already_checked_in/)
    assert.match(post, /scannedByName/)
    assert.match(post, /canAccessPrivateEvent/)
    const log = codeOf('apps/web/server/utils/event-scan-log.ts')
    assert.match(log, /event_scan_events/)
    assert.match(log, /scanned_by_name/)
    assert.match(log, /scanned_at/)
  })

  it('mini app scanner uses camera + ticket fallback and shows the scan table', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /Badge scanner/)
    assert.match(page, /\/api\/telegram\/mini\/badge-scanner/)
    assert.match(page, /BarcodeDetector/)
    assert.match(page, /jsqr/)
    assert.match(page, /startScannerCamera/)
    assert.match(page, /submitBadgeScan/)
    assert.match(page, /Recent scans/)
    assert.match(page, /Scanned by/)
    assert.match(page, /<table/)
  })
})
