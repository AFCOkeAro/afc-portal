/**
 * AFC-1476 Dec 2026 batch 19 contract:
 * - Telegram Sunday School class list reflects class gender/level/language/
 *   age band (male/female classes are distinguishable).
 * - Telegram quick attendance records newcomers and blessings only with the
 *   Adults Devotional Service, not every service.
 * - Telegram badge scanner supports session lock + repeated scanning:
 *   event check-in is idempotent, a locked session is recorded on check-in,
 *   duplicate scans are logged, and an outdoor/requires-checkout repeat scan
 *   records the return.
 * - Super admins can see Telegram-linked accounts with roles/modules/
 *   permissions, and are notified in Telegram when someone links a chat.
 * - Bundles/modules module-manager preview shows the module being prepared.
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
    .replace(/\/\/.*/g, '')

describe('Telegram Sunday School class identity + devotional-only recording', () => {
  it('returns and renders class gender, level, language and age band', () => {
    const route = codeOf('apps/web/server/api/telegram/mini/sunday-school.get.ts')
    assert.match(route, /gender\?: string \| null/)
    assert.match(route, /language\?: string \| null/)
    assert.match(
      route,
      /fields: 'id,class_name,branch,level,gender,language,age_min,age_max'/,
    )
    assert.match(route, /gender: cls\.gender \? String\(cls\.gender\) : 'all'/)
    assert.match(route, /age_min: typeof cls\.age_min === 'number'/)
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /function ssGenderLabel/)
    assert.match(page, /Male class/)
    assert.match(page, /Female class/)
    assert.match(page, /Mixed class/)
    assert.match(page, /ssClassAgeLabel/)
    assert.match(page, /ssGenderLabel\(cls\.gender\)/)
    assert.match(page, /ssGenderLabel\(ssSelectedClass\.gender\)/)
  })

  it('records newcomers for devotional and elementary, blessings only for devotional', () => {
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /const devotional = form\.service_key === 'devotional_adults'/)
    assert.match(route, /if \(devotional\) \{\s*\n\s*for \(const key of blessingKeys\)/)
    assert.match(
      route,
      /sheetBody\[key\] = devotional \? \(form\[key\] \?\? null\) : null/,
    )
    assert.match(
      route,
      /const supportsNewcomers = devotional \|\| form\.service_key === 'elementary'/,
    )
    assert.match(
      route,
      /if \(supportsNewcomers\) \{\s*\n\s*await upsertCount\('newcomers'/,
    )
    assert.match(
      route,
      /\.\.\.\(supportsNewcomers \? \[`Newcomers: \$\{newcomers\}`\] : \[\]\)/,
    )
    assert.match(
      route,
      /\.\.\.\(devotional \? \[`Blessings: \$\{blessingsTotal\}`\] : \[\]\)/,
    )
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(
      page,
      /attendanceForm\.service_key === 'devotional_adults' \|\|\s*attendanceForm\.service_key === 'elementary'[\s\S]{0,300}Newcomers/,
    )
    assert.match(
      page,
      /Newcomers are recorded with the Adults Devotional and Elementary/,
    )
    assert.match(
      page,
      /attendanceForm\.service_key === 'devotional_adults'[\s\S]{0,200}Blessings/,
    )
    assert.match(page, /watch\(\s*\(\) => attendanceForm\.service_key/)
  })
})

describe('Telegram badge scanner session lock + repeated scanning', () => {
  it('returns event sessions and accepts session_id for check-in', () => {
    const get = codeOf('apps/web/server/api/telegram/mini/badge-scanner.get.ts')
    assert.match(get, /SESSION_FIELDS/)
    assert.match(get, /requires_checkout/)
    assert.match(get, /sessions = sessionRows\s*\n?\s*\.filter\(/)
    assert.match(get, /requires_checkout: row\.requires_checkout === true/)
    assert.match(get, /sessions,/)
    const post = codeOf('apps/web/server/api/telegram/mini/badge-scanner.post.ts')
    assert.match(post, /session_id: z\.string\(\)\.uuid\(\)\.optional\(\)/)
    assert.match(post, /recordEventSessionAttendance/)
    assert.match(post, /autoReturn: sessionRow\.requires_checkout === true/)
    assert.match(post, /session_refused/)
    assert.match(post, /const session = await recordSession\(row\)/)
  })

  it('records session attendance, duplicate scans and outdoor returns', () => {
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/utils/event-session-attendance.ts')),
    )
    const helper = codeOf('apps/web/server/utils/event-session-attendance.ts')
    assert.match(helper, /export async function recordEventSessionAttendance/)
    assert.match(helper, /attendance_records/)
    assert.match(helper, /attendance_session_checkouts/)
    assert.match(helper, /trigger: 'repeat_scan_return'/)
    assert.match(helper, /check_in_duplicate/)
    assert.match(helper, /check_in_after_checkout/)
    assert.match(helper, /logSessionAttendanceEvent/)
  })

  it('mini app renders a locked session selector and repeat-scan result copy', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /interface MiniScannerSession/)
    assert.match(page, /scannerSessions/)
    assert.match(page, /scannerSessionId/)
    assert.match(page, /afc\.telegram\.scanner\.session\.v1/)
    assert.match(page, /restoreScannerSessionLock/)
    assert.match(page, /persistScannerSessionLock/)
    assert.match(page, /Scan session \(locked\)/)
    assert.match(page, /Session locked/)
    assert.match(page, /session_id: scannerSessionId\.value/)
    assert.match(page, /Return recorded/)
    assert.match(page, /Already in \{\{ scannerResult\.session\.name \}\}/)
    assert.match(page, /an outdoor session a repeat scan records the return/)
  })
})

describe('Super-admin Telegram-linked account visibility + notifications', () => {
  it('ships a super-admin-only linked accounts endpoint with roles/permissions', () => {
    const route = codeOf('apps/web/server/api/admin/telegram-linked.get.ts')
    assert.match(route, /requireSuperAdmin\(event\)/)
    assert.match(route, /loadLinkedTelegramAccounts/)
    const util = codeOf('apps/web/server/utils/telegram-linked.ts')
    assert.match(util, /export interface LinkedTelegramAccount/)
    assert.match(util, /roles: string\[\]/)
    assert.match(util, /permissions: string\[\]/)
    assert.match(util, /effectiveAccessForRoles/)
    assert.match(util, /ACCESS_SECTIONS/)
    assert.match(util, /grantsForRole/)
    assert.match(util, /customGrantsForRole/)
    assert.match(util, /overridesForRole/)
    assert.match(util, /loadLinkedTelegramAccounts/)
    assert.match(util, /notifySuperAdminsTelegramLink/)
    assert.match(util, /superAdminChatIds/)
    assert.match(util, /sendTelegramText/)
  })

  it('notifies super admins when a chat links via bot, self-service or people edit', () => {
    const bot = codeOf('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /notifySuperAdminsTelegramLink/)
    assert.match(bot, /source: chatState\.link_user_id \? 'user' : 'person'/)
    const me = codeOf('apps/web/server/api/me/telegram-chat-id.patch.ts')
    assert.match(me, /notifySuperAdminsTelegramLink/)
    assert.match(me, /value !== '' && value !== previous/)
    const people = codeOf('apps/web/server/api/people/[id].patch.ts')
    assert.match(people, /notifySuperAdminsTelegramLink/)
    assert.match(people, /source: 'person'/)
  })

  it('shows the linked accounts page and links it only for super admins', () => {
    assert.ok(existsSync(path.join(root, 'apps/web/pages/admin/telegram-links.vue')))
    const page = codeOf('apps/web/pages/admin/telegram-links.vue')
    assert.match(page, /admin-telegram-linked|admin-telegram-linked/)
    assert.match(page, /\/api\/admin\/telegram-linked/)
    assert.match(page, /Telegram-linked accounts/)
    assert.match(page, /Effective permissions/)
    assert.match(page, /account\.roles/)
    assert.match(page, /account\.modules/)
    assert.match(page, /account\.permissions/)
    const roles = codeOf('apps/web/pages/admin/roles.vue')
    assert.match(roles, /v-if="isSuperAdmin"/)
    assert.match(roles, /to="\/admin\/telegram-links"/)
  })
})

describe('Bundles and modules preview', () => {
  it('module manager preparation previews the module in the People add form', () => {
    const roles = codeOf('apps/web/pages/admin/roles.vue')
    assert.match(roles, /pendingBundle\.value\?\.staffRole === role/)
    assert.match(
      roles,
      /for \(const module of pendingBundle\.value\.modules\) found\.set/,
    )
    assert.match(roles, /roles: \[res\.data\.roleName\]/)
    const catalog = codeOf('apps/web/server/utils/admin-catalog.ts')
    assert.match(catalog, /export function buildModules/)
    assert.match(catalog, /export function bundlesWithModules/)
    const managers = codeOf('apps/web/server/utils/module-managers.ts')
    assert.match(managers, /export function moduleManagerCatalog/)
    assert.match(managers, /export function moduleRoleName/)
    assert.match(managers, /export function moduleActions/)
  })
})
