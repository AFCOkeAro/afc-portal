/**
 * Dec 18 batch 2 contract:
 *  - member login policy includes member_person (tobsowo/member login fix)
 *  - events collect feedback via WhatsApp replies while link form stays for
 *    other channels
 *  - Preview a scope Target picker loads branches/zones/users correctly
 *  - Roles & permissions grants access from an existing profile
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

describe('member login policy + existing profile access', () => {
  it('migration 0217 appends member_person to the No Access directus_users read fields', () => {
    const file =
      'services/directus/schema/migrations/20261218_0217_member_login_whatsapp_feedback.sql'
    assert.ok(existsSync(path.join(root, file)))
    const sql = read(file)
    assert.match(sql, /r\.name = 'No Access'/)
    assert.match(sql, /fields = fields \|\| ',member_person'/)
    assert.match(sql, /collection = 'directus_users'/)
    assert.ok(
      existsSync(path.join(root, 'tests/db/162_member_login_whatsapp_feedback.sql')),
    )
  })

  it('login requests both person and member_person after the policy fix', () => {
    const login = codeOf('apps/web/server/api/auth/login.post.ts')
    assert.match(login, /'person'/)
    assert.match(login, /'member_person'/)
    assert.match(login, /me\.data\.person \?\? me\.data\.member_person/)
  })

  it('migration 0218 adds staff token purpose and the reset route honours it', () => {
    const file =
      'services/directus/schema/migrations/20261218_0218_staff_set_password_tokens.sql'
    assert.ok(existsSync(path.join(root, file)))
    const sql = read(file)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'member'/)
    assert.match(sql, /CHECK \(purpose IN \('member', 'staff'\)\)/)
    assert.ok(existsSync(path.join(root, 'tests/db/163_staff_set_password_tokens.sql')))
    const reset = codeOf('apps/web/server/api/auth/member-password/reset.post.ts')
    assert.match(reset, /if \(tokenPurpose === 'staff'\) \{/)
    assert.match(reset, /if \(!user\) throwInvalidToken\(\)/)
    assert.match(reset, /account_exists_contact_office/)
    const util = codeOf('apps/web/server/utils/account-setup-link.ts')
    assert.match(util, /sendAccountSetupLink/)
    assert.match(util, /purpose: 'staff'/)
  })
})

describe('WhatsApp feedback replies while form stays for other channels', () => {
  it('events carry a feedback_whatsapp_mode switch with form default', () => {
    const migration = read(
      'services/directus/schema/migrations/20261218_0217_member_login_whatsapp_feedback.sql',
    )
    assert.match(
      migration,
      /ADD COLUMN IF NOT EXISTS feedback_whatsapp_mode boolean NOT NULL DEFAULT false/,
    )
    assert.match(
      migration,
      /ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'form'/,
    )
    assert.match(migration, /event_feedback_source_check/)
    assert.match(
      migration,
      /GRANT INSERT \(source\), UPDATE \(source\) ON event_feedback/,
    )
    const schema = read('packages/shared/src/schemas/event.ts')
    assert.match(schema, /feedback_whatsapp_mode: z\.boolean\(\)\.default\(false\)/)
    assert.match(schema, /feedback_whatsapp_mode: form\.feedback_whatsapp_mode/)
  })

  it('the webhook captures inbound replies as event_feedback source=whatsapp', () => {
    const webhook = read('apps/web/server/api/webhooks/whatsapp.post.ts')
    assert.match(webhook, /recordWhatsappFeedbackReply/)
    const util = read('apps/web/server/utils/event-feedback-whatsapp.ts')
    assert.match(util, /source: 'whatsapp'/)
    assert.match(util, /feedback_whatsapp_mode !== true/)
    assert.match(util, /eventRow\.feedback_enabled !== true/)
    assert.match(util, /parseFeedbackReply/)
    assert.match(util, /whatsappPhoneCandidates/)
    assert.match(util, /skipped_attend_or_stop/)
    // no raw message/phone logging
    assert.doesNotMatch(webhook, /console\.(info|log)\([^)]*inbound\./)
    const feedbackList = read('apps/web/components/FeedbackList.vue')
    assert.match(feedbackList, /Collect WhatsApp feedback via replies/)
    assert.match(feedbackList, /feedback_whatsapp_mode/)
    assert.match(feedbackList, /stays available for email, SMS and other channels/)
    assert.match(feedbackList, /row\.source === 'whatsapp'/)
  })

  it('the public form still posts source=form for other channels', () => {
    const route = codeOf('apps/web/server/api/public/events/[id]/feedback.post.ts')
    assert.match(route, /source: 'form'/)
    assert.match(route, /SUBMISSION_KEYS/)
  })
})

describe('Preview a scope Target picker works for branch, zone and person', () => {
  it('unwraps array branch/zone responses and searches admin users', () => {
    const page = codeOf('apps/web/pages/admin/impersonate.vue')
    assert.match(page, /unwrapList/)
    assert.match(page, /Array\.isArray\(res\)/)
    assert.match(page, /api\.get<BranchRow\[\] \| \{ data: BranchRow\[\] \}>/)
    assert.match(page, /\/api\/admin\/users/)
    assert.match(page, /userOptions/)
    assert.match(page, /server-search/)
    assert.match(page, /onUserSearch/)
  })
})

describe('Roles & permissions grant access from an existing profile', () => {
  it('UI replaces manual name/email creation with a people profile picker', () => {
    const ui = read('apps/web/pages/admin/roles.vue')
    assert.match(ui, /Existing person profile/)
    assert.match(ui, /searchAddProfiles/)
    assert.match(ui, /\/api\/people/)
    assert.match(ui, /person_id/)
    assert.doesNotMatch(ui, /v-model="addForm\.email"/)
    assert.doesNotMatch(ui, /v-model="addForm\.first_name"/)
    assert.doesNotMatch(ui, /v-model="addForm\.last_name"/)
  })

  it('API reads the existing people row and links the login to it', () => {
    const post = codeOf('apps/web/server/api/admin/users/index.post.ts')
    assert.match(post, /body\?\.person_id/)
    assert.match(post, /\/items\/people\/\$\{personId\}/)
    assert.match(post, /person: personId/)
    assert.match(post, /MEMBER_NO_ACCESS_ROLE/)
    assert.match(post, /upgraded: Boolean\(login\)/)
    // never creates a people row
    assert.doesNotMatch(post, /\/items\/people'\s*,\s*\{[\s\S]{0,60}method: 'POST'/)
  })
})

describe('multi-role staff, logout error page and full permission list', () => {
  it('migration 0219 adds staff_roles and backfills', () => {
    const file = 'services/directus/schema/migrations/20261218_0219_multi_staff_roles.sql'
    assert.ok(existsSync(path.join(root, file)))
    const sql = read(file)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS staff_roles jsonb/)
    assert.match(sql, /jsonb_build_array\(staff_role\)/)
    assert.match(sql, /fields = fields \|\| ',staff_roles'/)
    assert.ok(existsSync(path.join(root, 'tests/db/164_multi_staff_roles.sql')))
  })

  it('login, session shape and scope union staffRoles', () => {
    const login = read('apps/web/server/api/auth/login.post.ts')
    assert.match(login, /staff_roles/)
    assert.match(login, /staffRoles/)
    const portal = read('apps/web/server/utils/portal.ts')
    assert.match(portal, /roles: StaffRole\[\]/)
    assert.match(portal, /grantsForRoles/)
    const auth = read('packages/shared/src/auth.ts')
    assert.match(auth, /staffRoles\?: string\[\]/)
    assert.match(auth, /userStaffRoles/)
    const perms = read('apps/web/server/api/me/permissions.get.ts')
    assert.match(perms, /userStaffRoles/)
    assert.match(perms, /hiddenFieldsForRoles/)
  })

  it('admin assignment accepts multiple roles and UI uses multi-select', () => {
    for (const rel of [
      'apps/web/server/api/admin/users/index.post.ts',
      'apps/web/server/api/admin/users/[id].patch.ts',
      'apps/web/server/api/admin/users/index.get.ts',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /staff_roles/, rel)
    }
    const ui = read('apps/web/pages/admin/roles.vue')
    assert.match(ui, /Staff roles \(one or more\)/)
    assert.match(ui, /:multiple="true"/)
    assert.match(ui, /userRoleList/)
  })

  it('403 error page offers sign out and role matrix lists full collections', () => {
    const err = read('apps/web/error.vue')
    assert.match(err, /No staff access yet/)
    assert.match(err, /Sign out/)
    assert.match(err, /\/api\/auth\/logout/)
    assert.match(err, /sign out and sign back in/i)
    const matrix = read('apps/web/server/api/admin/roles-matrix.get.ts')
    assert.match(matrix, /COLLECTIONS/)
    assert.match(matrix, /collections,/)
    const ui = read('apps/web/pages/admin/roles.vue')
    assert.match(ui, /matrixCollections/)
    assert.match(ui, /Refresh permissions/)
    assert.match(ui, /generated live from the role matrix/i)
  })

  it('Telegram card unwraps the API envelope', () => {
    const page = read('apps/web/pages/hardening/status.vue')
    assert.match(page, /\.then\(\(res\) => res\.data\)/)
    assert.match(page, /telegramStatus\?\.configured/)
  })
})

describe('Telegram profile chat ids and scoped pastor report', () => {
  it('migration 0220 adds people.telegram_chat_id', () => {
    const file =
      'services/directus/schema/migrations/20261218_0220_person_telegram_chat_id.sql'
    assert.ok(existsSync(path.join(root, file)))
    const sql = read(file)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS telegram_chat_id text/)
    assert.match(sql, /GRANT SELECT \(telegram_chat_id\)/)
    assert.ok(existsSync(path.join(root, 'tests/db/165_person_telegram_chat_id.sql')))
  })

  it('profile field saves and validates the chat id', () => {
    const page = read('apps/web/pages/people/[id].vue')
    assert.match(page, /Telegram pastor report/)
    assert.match(page, /saveTelegramChatId/)
    assert.match(page, /telegram_chat_id/)
    const route = codeOf('apps/web/server/api/people/[id].patch.ts')
    assert.match(route, /telegram_chat_id/)
    assert.match(route, /Invalid Telegram chat id/)
    const detail = read('apps/web/server/api/people/[id].get.ts')
    assert.match(detail, /telegram_chat_id/)
  })

  it('recipients are scoped by branch, zone or area and env ids validate', () => {
    const util = read('apps/web/server/utils/telegram-recipients.ts')
    assert.match(util, /loadTelegramRecipients/)
    assert.match(util, /areaOfficer/)
    assert.match(util, /zoneOfficer/)
    assert.match(util, /pastoredBranch/)
    assert.match(util, /scopeLabel: `\$\{areaName\} \(Area\)`/)
    assert.match(util, /scopeLabel: `\$\{zoneName\} \(Zone\)`/)
    assert.match(read('apps/web/server/utils/telegram.ts'), /\\d\{6,20\}/)
  })

  it('pastor report accepts branch filters and the cron sends per-recipient scoped text', () => {
    const report = read('apps/web/server/utils/pastor-report.ts')
    assert.match(report, /branchIds: string\[\] \| null = null/)
    assert.match(report, /scopeLabel/)
    assert.match(report, /branch: \{ _in: branchIds \}/)
    const cron = read('apps/web/server/api/cron/pastor-report.post.ts')
    assert.match(cron, /loadTelegramRecipients/)
    assert.match(cron, /buildPastorReport\(event, serverToken, kind, now, \{/)
    assert.match(cron, /branchIds: recipient\.branchIds/)
    assert.match(cron, /pastorChatIds: \[recipient\.chatId\]/)
  })

  it('status/test count profile recipients and UI explains failures', () => {
    const status = read('apps/web/server/api/admin/telegram-status.get.ts')
    assert.match(status, /profileCount/)
    assert.match(status, /loadTelegramRecipients/)
    const test = read('apps/web/server/api/admin/telegram-test.post.ts')
    assert.match(test, /loadTelegramRecipients/)
    assert.match(test, /chatHint/)
    const page = read('apps/web/pages/hardening/status.vue')
    assert.match(page, /Profile chat ids/)
    assert.match(page, /Telegram delivery failures/)
    assert.match(page, /Telegram chat id/)
  })
})

describe('staff password reset and role rename / scroll / simpler reference UI', () => {
  it('staff forgot-password route and page handle staff accounts with purpose=staff', () => {
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/auth/staff-password/request.post.ts'),
      ),
    )
    const route = read('apps/web/server/api/auth/staff-password/request.post.ts')
    assert.match(route, /staff-reset-ip/)
    assert.match(route, /sendAccountSetupLink/)
    assert.ok(existsSync(path.join(root, 'apps/web/pages/staff/forgot.vue')))
    const guard = read('apps/web/middleware/auth.global.ts')
    assert.match(guard, /'\/staff\/forgot'/)
    const login = read('apps/web/pages/staff/login.vue')
    assert.match(login, /\/staff\/forgot/)
    assert.match(login, /Forgot password/)
    const reset = read('apps/web/pages/member/reset.vue')
    assert.match(reset, /isStaffLink/)
    assert.match(reset, /\/staff\/login\?reset=1/)
    const setup = read('apps/web/server/utils/account-setup-link.ts')
    assert.match(setup, /staff=1/)
  })

  it('custom roles can be renamed, updating holders', () => {
    const route = codeOf('apps/web/server/api/admin/roles/[id].patch.ts')
    assert.match(route, /Built-in role names are fixed/)
    assert.match(route, /staff_roles/)
    assert.match(route, /forgetRoleGrantCaches/)
    const ui = read('apps/web/pages/admin/roles.vue')
    assert.match(ui, /Rename custom role/)
    assert.match(ui, /renameRole\(/)
  })

  it('permission toggles reload silently and restore scroll position', () => {
    const ui = read('apps/web/pages/admin/roles.vue')
    assert.match(ui, /loadRolePermissions\(silent = false\)/)
    assert.match(ui, /const scrollY = import\.meta\.client \? window\.scrollY : 0/)
    assert.match(ui, /loadRolePermissions\(true\)/)
    assert.match(ui, /permTableRef/)
    assert.match(ui, /window\.scrollTo\(\{ top: scrollY \}\)/)
  })

  it('reference tab shows bundles first and hides technical sections', () => {
    const ui = read('apps/web/pages/admin/roles.vue')
    assert.match(ui, /Start with a bundle/)
    assert.match(ui, /Show modules & module managers \(advanced\)/)
    assert.match(ui, /showTechnicalReference/)
    assert.match(ui, /Bundles & modules/)
  })

  it('Akoki-style youth officer area scope flows into login, preview and youth list', () => {
    const helper = read('apps/web/server/utils/person-scope.ts')
    assert.match(helper, /resolvePersonScopeHints/)
    assert.match(helper, /youth_officers/)
    assert.match(helper, /overseer/)
    const login = read('apps/web/server/api/auth/login.post.ts')
    assert.match(login, /resolvePersonScopeHints/)
    const imp = read('apps/web/server/utils/impersonation.ts')
    assert.match(imp, /resolvePersonScopeHints/)
    const portal = read('apps/web/server/utils/portal.ts')
    assert.match(portal, /areaId\) \{/)
    const youth = read('apps/web/server/utils/youth-officers.ts')
    assert.match(youth, /row\.scope_level === 'area'/)
  })
})

describe('Area-only scope, lookup-safe navigation and organiser discovery', () => {
  it('area counts as a scope in shared matrix, portal and /api/me/permissions', () => {
    const matrix = read('packages/shared/src/role-matrix.ts')
    assert.match(matrix, /areaId\?: string \| null/)
    assert.match(matrix, /input\.areaId/)
    const portal = read('apps/web/server/utils/portal.ts')
    assert.match(portal, /resolveLiveUserScope/)
    assert.match(portal, /no branch, zone or area scope/)
    const perms = read('apps/web/server/api/me/permissions.get.ts')
    assert.match(perms, /session\.user\.areaId/)
    assert.match(perms, /resolveLiveUserScope/)
    assert.match(perms, /areaId: session\.user\.areaId/)
    const helper = read('apps/web/server/utils/person-scope.ts')
    assert.match(helper, /resolveLiveUserScope/)
    assert.match(helper, /resolvePersonScopeHints/)
  })

  it('lookup-backed pages do not create a sidebar section on their own', () => {
    const nav = read('apps/web/utils/navigation.ts')
    const documents = nav.match(/label: 'Documents',[\s\S]*?groupTrigger: false/g) ?? []
    assert.ok(documents.length >= 2, 'Documents entries are non-triggering')
    assert.match(
      nav,
      /label: 'Church Profiles',[\s\S]*?groupTrigger: false/,
      'Churches requires a real worship capability to open the section',
    )
    assert.match(nav, /label: 'Quarterly reports',[\s\S]*?groupTrigger: false/)
    assert.match(nav, /navigationGroupAllowed/)
    assert.match(nav, /navigationPathAllowed/)
    const layout = read('apps/web/layouts/default.vue')
    assert.match(layout, /visibleNavigationSections\(permissions\.can\)/)
    assert.match(layout, /permissions\.organiser/)
    assert.match(layout, /to: '\/organiser'/)
  })

  it('route guard hides unavailable pages and provides a friendly no-access page', () => {
    const guard = read('apps/web/middleware/auth.global.ts')
    assert.match(guard, /navigationPathAllowed\(to\.path, permissions\.can\)/)
    assert.match(guard, /navigateTo\('\/no-access'/)
    assert.match(guard, /navigateTo\('\/organiser'/)
    assert.ok(existsSync(path.join(root, 'apps/web/pages/no-access.vue')))
    const page = read('apps/web/pages/no-access.vue')
    assert.match(page, /No modules assigned yet/)
    assert.match(page, /Sign out/)
    const perms = read('apps/web/composables/usePermissions.ts')
    assert.match(perms, /organiser/)
  })

  it('organiser workspace is exposed from /api/me/permissions for collaborators', () => {
    const perms = read('apps/web/server/api/me/permissions.get.ts')
    assert.match(perms, /loadOrganiserContext/)
    assert.match(perms, /organiser =/)
    assert.match(perms, /organiser,/)
    const shared = read('packages/shared/src/permissions.ts')
    assert.match(shared, /organiser\?: boolean/)
  })

  it('preview start/exit resets capabilities and hard-navigates instead of stale UI', () => {
    const picker = read('apps/web/pages/admin/impersonate.vue')
    assert.match(picker, /permissions\.reset\(\)/)
    assert.match(picker, /window\.location\.assign\('\/dashboard'\)/)
    const banner = read('apps/web/components/ImpersonationBanner.vue')
    assert.match(banner, /permissions\.reset\(\)/)
    assert.match(banner, /window\.location\.assign\('\/dashboard'\)/)
  })
})

describe('staff login policy exposes member_person', () => {
  it('migration 0221 adds member_person to every directus_users read policy', () => {
    const file =
      'services/directus/schema/migrations/20261219_0221_staff_login_member_person.sql'
    assert.ok(existsSync(path.join(root, file)))
    const sql = read(file)
    assert.match(sql, /SET fields = fields \|\| ',member_person'/)
    assert.match(sql, /collection = 'directus_users'/)
    assert.match(sql, /action = 'read'/)
    assert.ok(existsSync(path.join(root, 'tests/db/166_staff_login_member_person.sql')))
  })

  it('login retries without member_person when a policy hides fields', () => {
    const login = read('apps/web/server/api/auth/login.post.ts')
    assert.match(login, /baseUserFields/)
    assert.match(login, /typeof me\.data\.email !== 'string'/)
    assert.match(login, /fields: baseUserFields\.join\(','\)/)
  })

  it('future role bootstrap policy lists include member_person', () => {
    for (const rel of [
      'apps/web/server/api/admin/roles/index.post.ts',
      'apps/web/server/api/admin/module-managers.post.ts',
      'apps/web/server/api/admin/registration-assistant/ensure.post.ts',
    ]) {
      assert.match(read(rel), /'member_person'/, rel)
    }
  })
})

describe('youth 403 fix, zone branch expansion and Telegram bot/mini app', () => {
  it('zone scope merges branches under the zone even with a home branch', () => {
    const portal = read('apps/web/server/utils/portal.ts')
    assert.match(portal, /if \(!isArea && zoneIds\.length > 0\) \{/)
    assert.match(portal, /if \(!branchIds\.includes\(id\)\) branchIds\.push\(id\)/)
    const feed = read('apps/web/server/utils/youth-feed.ts')
    assert.match(feed, /zoneScopeFilter\(scope\)/)
    assert.match(feed, /branch: \{ _in: scope\.branchIds \}/)
  })

  it('youth profile reads resolve names with the server token, not the user people grant', () => {
    const feed = read('apps/web/server/utils/youth-feed.ts')
    assert.match(feed, /derivedReadToken/)
    assert.match(feed, /const lookupToken = await derivedReadToken/)
    assert.match(feed, /directusFetch<\{ data: Array<Record<string, unknown>> \}>/)
    const sync = read('apps/web/server/utils/youth-profile-sync.ts')
    assert.match(sync, /accessToken: token/)
    assert.doesNotMatch(sync, /fetchAllScoped\(/)
    const trackers = read('apps/web/server/utils/youth-trackers.ts')
    assert.match(trackers, /lookupToken/)
  })

  it('directusFetch retries GET rate limits instead of reporting 403', () => {
    const src = read('apps/web/server/utils/directus.ts')
    assert.match(src, /status === 429/)
    assert.match(src, /rateLimitedRetries < 2/)
    assert.match(src, /rateLimitedRetries \+ 1/)
  })

  it('pastor report adds branch names, upcoming events and lists every item without a cap', () => {
    const src = read('apps/web/server/utils/pastor-report.ts')
    assert.match(src, /branchName\?: string \| null/)
    assert.match(src, /collectUpcomingEvents/)
    assert.match(src, /📅 Upcoming events \(next 7 days\)/)
    assert.match(src, /const shown = lines\.map/)
    assert.doesNotMatch(src, /…and .*more/)
    assert.match(src, /line\.branchName/)
  })

  it('migration 0222 adds telegram_bot_chats and webhook/commands exist', () => {
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261219_0222_telegram_bot_chats.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/167_telegram_bot_chats.sql')))
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /telegramWebhookSecret/)
    assert.match(bot, /verifyTelegramInitData/)
    for (const cmd of [
      "'report'",
      "'weekly'",
      "'events'",
      "'attendance'",
      "'tasks'",
      "'app'",
    ]) {
      assert.match(bot, new RegExp(cmd))
    }
    const webhook = read('apps/web/server/api/telegram/webhook.post.ts')
    assert.match(webhook, /x-telegram-bot-api-secret-token/)
    assert.match(webhook, /handleTelegramUpdate/)
    const mini = read('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /verifyTelegramInitData/)
    assert.match(mini, /attendance/)
    assert.match(mini, /events/)
    assert.match(mini, /youth_monthly_reports/)
    assert.ok(existsSync(path.join(root, 'apps/web/pages/telegram/app.vue')))
    const guard = read('apps/web/middleware/auth.global.ts')
    assert.match(guard, /'\/telegram\/app'/)
    const updates = read('apps/web/server/api/admin/telegram-updates.get.ts')
    assert.match(updates, /telegram_bot_chats/)
  })

  it('area-level purse visible to area-scoped custom role', () => {
    const src = read('apps/web/server/utils/youth-purse.ts')
    assert.match(src, /scope\.areaId\) allowedAreaIds\.add/)
  })

  it('task, transfer, leave and purse actions push immediate Telegram notices', () => {
    const notify = read('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /notifyTelegramScope/)
    assert.match(notify, /notifyTelegramPeople/)
    assert.match(notify, /notifyTelegramUser/)
    for (const rel of [
      'apps/web/server/api/tasks/index.post.ts',
      'apps/web/server/api/tasks/from-template.post.ts',
      'apps/web/server/api/transfers/index.post.ts',
      'apps/web/server/api/transfers/[id].patch.ts',
      'apps/web/server/api/leave-requests/index.post.ts',
      'apps/web/server/api/leave-requests/[id].patch.ts',
      'apps/web/server/api/youth/purse/transactions.post.ts',
    ]) {
      assert.match(read(rel), /telegram-notify/, rel)
    }
  })
})

describe('Telegram bot menu, mini app copy and group leadership alerts', () => {
  it('bot command menu + dynamic mini app initData loading + tap-to-copy chat id', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /TELEGRAM_BOT_COMMANDS/)
    assert.match(bot, /command: 'app'/)
    assert.match(bot, /Tap the above number to copy it and paste it in your profile/)
    const page = read('apps/web/pages/telegram/app.vue')
    assert.match(page, /telegram-web-app\.js/)
    assert.match(page, /tgWebAppData/)
    assert.match(page, /copyChatId/)
    assert.match(page, /navigator\.clipboard\.writeText/)
    assert.match(page, /Area Admin Officer/)
  })

  it('Telegram initData supports HMAC variants and Ed25519 signature fallback', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /telegramRawCheckString/)
    assert.match(bot, /telegramSignatureValid/)
    assert.match(bot, /e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d/)
    assert.match(
      read('apps/web/server/api/telegram/mini.get.ts'),
      /telegram-mini\] rejected/,
    )
  })

  it('Telegram initData accepts signature variants', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /dropSignature/)
    assert.match(bot, /telegramSignatureValid/)
    assert.match(bot, /signature/)
  })

  it('group leadership gets Telegram updates for announcements, celebrations and events', () => {
    const notify = read('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /loadDepartmentLeadershipIds/)
    assert.match(notify, /notifyTelegramDepartmentLeaders/)
    assert.match(notify, /notifyTelegramPersonGroupLeaders/)
    assert.match(notify, /notifyTelegramEventPublished/)
    for (const rel of [
      'apps/web/server/api/departments/[id]/announcements.post.ts',
      'apps/web/server/api/celebrations/index.post.ts',
      'apps/web/server/api/celebrations/[id]/transition.post.ts',
      'apps/web/server/api/events/index.post.ts',
      'apps/web/server/api/events/[id].patch.ts',
      'apps/web/server/api/events/[id]/unit-reports.post.ts',
      'apps/web/server/api/department-purse/transactions.post.ts',
    ]) {
      assert.match(read(rel), /telegram-notify/, rel)
    }
  })
})

describe('Telegram CSP, tap-copy code and leader self-service chat ID', () => {
  it('CSP allows the Telegram WebApp SDK script', () => {
    const headers = read('apps/web/server/middleware/security-headers.ts')
    assert.match(headers, /script-src[^\n]*https:\/\/telegram\.org/)
    const page = read('apps/web/pages/telegram/app.vue')
    assert.match(page, /telegram-web-app\.js/)
  })

  it('chat ID is quoted in backticks and tap copy has a hidden-textarea fallback', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.ok(bot.includes('`\\`${chatId}\\``'), 'bot quotes chat id in backticks')
    assert.match(bot, /parse_mode: 'Markdown'/)
    const page = read('apps/web/pages/telegram/app.vue')
    assert.ok(page.includes('`{{ data.chatId }}`'), 'mini app shows chat id in backticks')
    assert.match(page, /document\.createElement\('textarea'\)/)
    assert.match(page, /document\.execCommand\('copy'\)/)
  })

  it('leaders can update their own chat id from settings or member profile', () => {
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/me/telegram-chat-id.get.ts')),
    )
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/me/telegram-chat-id.patch.ts')),
    )
    const patch = read('apps/web/server/api/me/telegram-chat-id.patch.ts')
    assert.match(patch, /session\.session\.user\.personId/)
    assert.match(patch, /telegram_chat_id/)
    const card = read('apps/web/components/TelegramChatIdCard.vue')
    assert.match(card, /\/api\/me\/telegram-chat-id/)
    assert.match(read('apps/web/pages/settings.vue'), /<TelegramChatIdCard/)
    assert.match(read('apps/web/pages/member/profile.vue'), /<TelegramChatIdCard/)
  })
})

describe('Telegram launch-data extraction, copy button and email-code chat linking', () => {
  it('mini app waits for SDK initData before URL fallback and parses launch hash robustly', () => {
    const page = read('apps/web/pages/telegram/app.vue')
    assert.match(page, /extractLaunchData/)
    assert.match(page, /tgWebAppVersion\/Platform\/ThemeParams|tgWebApp\(\?:Version/)
    assert.match(page, /Wait for the SDK/)
    assert.match(page, /attempt < 40/)
  })

  it('bot chat-id replies include a Telegram copy_text button', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /copy_text: \{ text: chatId \}/)
    assert.match(bot, /sendChatIdReply/)
    assert.match(bot, /Copy chat ID/)
  })

  it('bot /link verifies email with a 6-digit code before saving chat id', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /command === 'link'/)
    assert.match(bot, /command === 'unlink'/)
    assert.match(bot, /findTelegramLinkTarget/)
    assert.match(bot, /sendTelegramLinkCodeEmail/)
    assert.match(bot, /linkCodeHash/)
    assert.match(bot, /timingSafeEqual/)
    assert.match(bot, /telegram_chat_id: chatId/)
    const mail = read('apps/web/server/utils/member-mail.ts')
    assert.match(mail, /sendTelegramLinkCodeEmail/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261219_0223_telegram_chat_link_state.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/168_telegram_chat_link_state.sql')))
  })
})

describe('Telegram /start link button, staff email linking and mini app candidate diagnostics', () => {
  it('/start welcome offers an inline Link my chat callback button', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /chatActionKeyboard/)
    assert.match(bot, /text: '🔗 Link my chat', callback_data: 'link'/)
    assert.match(bot, /callback_query/)
    assert.match(bot, /answerCallbackQuery/)
    assert.match(bot, /callback\.data === 'link'/)
  })

  it('/link supports staff login emails without a person record', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /findTelegramLinkTarget/)
    assert.match(bot, /kind: 'person' \| 'user'/)
    assert.match(bot, /link_user_id/)
    assert.match(bot, /const userId = String\(chatState\.link_user_id\)/)
    assert.match(bot, /\/users\/\$\{encodeURIComponent\(userId\)\}/)
    const recipients = read('apps/web/server/utils/telegram-recipients.ts')
    assert.match(recipients, /telegram_chat_id: \{ _nnull: true \}/)
    assert.match(recipients, /source: 'user'/)
    assert.match(recipients, /userId: string \| null/)
    const patch = read('apps/web/server/api/me/telegram-chat-id.patch.ts')
    assert.match(patch, /kind: 'person' \| 'user'/)
    assert.match(patch, /\/users\/\$\{target\.id\}/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261219_0224_telegram_user_link.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/169_telegram_user_link.sql')))
  })

  it('mini app sends candidate initData variants and safe diagnostics', () => {
    const page = read('apps/web/pages/telegram/app.vue')
    assert.match(page, /initDataCandidates/)
    assert.match(page, /initDataFromUnsafe/)
    assert.match(page, /x-telegram-init-data-candidates/)
    assert.match(page, /x-telegram-debug/)
    assert.match(page, /safeKeys/)
    const mini = read('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /base64url/)
    assert.match(mini, /candidateSummary/)
    assert.match(mini, /x-telegram-debug/)
  })
})

describe('Weekly attendance last-attendance summary, submission copies, daily reminders and member youth details', () => {
  it('weekly attendance history returns totals, blessings and newcomers with last-attendance card', () => {
    const history = read('apps/web/server/api/attendance/sheets/history.get.ts')
    assert.match(history, /total_attendance/)
    assert.match(history, /blessings_total/)
    assert.match(history, /newcomers_total/)
    assert.match(history, /attendance_counts/)
    const page = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(page, /Last attendance/)
    assert.match(page, /lastAttendance/)
    assert.match(page, /Total attendance/)
    assert.match(page, /Newcomers/)
    assert.match(page, /capability\('youth', 'Young People Service', 'Youths'\)/)
    const nav = read('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Weekly attendance'/)
    assert.match(
      read('apps/web/server/utils/attendance-weekly.ts'),
      /attendance_sheets', 'update'/,
    )
  })

  it('attendance and report submissions notify the branch pastor and zonal leaders', () => {
    const notify = read('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /loadBranchSubmissionAudience/)
    assert.match(notify, /notifyBranchSubmission/)
    assert.match(notify, /branch\.pastor/)
    assert.match(notify, /zoneRes\.data\?\.leader/)
    assert.match(notify, /youth_officers/)
    assert.match(notify, /\\\(Zone\\\)\$/)
    for (const rel of [
      'apps/web/server/api/attendance/sheets/index.put.ts',
      'apps/web/server/api/youth/monthly-reports.post.ts',
      'apps/web/server/api/public/youth-monthly-reports.post.ts',
      'apps/web/server/api/church-quarterly-reports.post.ts',
      'apps/web/server/api/public/church-quarterly-reports.post.ts',
    ]) {
      assert.match(read(rel), /notifyBranchSubmission/, rel)
    }
  })

  it('daily reminders cron covers attendance, youth monthly and quarterly reports', () => {
    const cron = read('apps/web/server/api/cron/daily-reminders.post.ts')
    assert.match(cron, /weekly attendance/i)
    assert.match(cron, /youth monthly report/i)
    assert.match(cron, /church quarterly report/i)
    assert.match(cron, /attendance_sheets/)
    assert.match(cron, /youth_monthly_reports/)
    assert.match(cron, /church_quarterly_reports/)
    assert.match(cron, /isLoopback/)
    assert.match(cron, /dry/)
    assert.ok(existsSync(path.join(root, 'scripts/ops/afc-daily-reminder-cron.sh')))
  })

  it('member portal exposes the signed-in member youth details', () => {
    const me = read('apps/web/server/api/member/me.get.ts')
    assert.match(me, /youth_profiles/)
    assert.match(me, /person_milestones/)
    assert.match(me, /person_previous_branches/)
    assert.match(me, /youth_profile: youthProfile/)
    const types = read('apps/web/types/member-profile.ts')
    assert.match(types, /MemberYouthProfile/)
    assert.match(types, /youth_profile: MemberYouthProfile \| null/)
    const page = read('apps/web/pages/member/index.vue')
    assert.match(page, /Youth details/)
    assert.match(page, /data\.youth_profile/)
  })
})

describe('Telegram mini app role-gated submissions for attendance, reports and feedback', () => {
  it('resolves mini app permissions from linked staff roles, custom grants and scope', () => {
    const access = read('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /verifyTelegramMiniRequest/)
    assert.match(access, /resolveTelegramMiniAccess/)
    assert.match(access, /userStaffRoles/)
    assert.match(access, /customGrantsForRole/)
    assert.match(access, /overridesForRole/)
    assert.match(access, /canSubmitAttendance/)
    assert.match(access, /canSubmitYouthReport/)
    assert.match(access, /canSubmitQuarterlyReport/)
    assert.match(access, /canSubmitFeedback/)
    assert.match(access, /miniBranchInScope/)
    const mini = read('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /permissions:/)
    assert.match(mini, /feedbackEvents/)
    assert.match(mini, /branches: miniAccess/)
  })

  it('mini app write endpoints enforce initData, permissions and scope', () => {
    const endpoints = [
      'apps/web/server/api/telegram/mini/attendance.post.ts',
      'apps/web/server/api/telegram/mini/youth-report.post.ts',
      'apps/web/server/api/telegram/mini/quarterly-report.post.ts',
      'apps/web/server/api/telegram/mini/feedback.post.ts',
    ]
    const miniReportUtil = read('apps/web/server/utils/telegram-mini-reports.ts')
    assert.match(miniReportUtil, /verifyTelegramMiniRequest/)
    assert.match(miniReportUtil, /resolveTelegramMiniAccess/)
    for (const rel of endpoints) {
      const src = read(rel)
      const delegated = /requireYouthMiniAccess|requireQuarterlyMiniAccess/.test(src)
      if (delegated) {
        assert.match(src, /requireYouthMiniAccess|requireQuarterlyMiniAccess/, rel)
      } else {
        assert.match(src, /verifyTelegramMiniRequest/, rel)
        assert.match(src, /resolveTelegramMiniAccess/, rel)
      }
      assert.match(src, /miniBranchInScope/, rel)
    }
    const attendance = read('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(attendance, /attendance_sheets/)
    assert.match(attendance, /attendance_sessions/)
    assert.match(attendance, /attendance_counts/)
    assert.match(attendance, /notifyBranchSubmission/)
    const youth = read('apps/web/server/api/telegram/mini/youth-report.post.ts')
    assert.match(youth, /youth_monthly_reports/)
    assert.match(youth, /notifyBranchSubmission/)
    const quarterly = read('apps/web/server/api/telegram/mini/quarterly-report.post.ts')
    assert.match(quarterly, /church_quarterly_reports/)
    assert.match(quarterly, /notifyBranchSubmission/)
    const feedback = read('apps/web/server/api/telegram/mini/feedback.post.ts')
    assert.match(feedback, /event_feedback/)
    assert.match(feedback, /feedback_enabled/)
  })

  it('mini app shows submit tabs only for permitted actions', () => {
    const page = read('apps/web/pages/telegram/app.vue')
    assert.match(page, /canSubmitAttendance/)
    assert.match(page, /canSubmitYouthReport/)
    assert.match(page, /canSubmitQuarterlyReport/)
    assert.match(page, /canSubmitFeedback/)
    assert.match(page, /\/api\/telegram\/mini\/attendance/)
    assert.match(page, /\/api\/telegram\/mini\/youth-report/)
    assert.match(page, /\/api\/telegram\/mini\/quarterly-report/)
    assert.match(page, /\/api\/telegram\/mini\/feedback/)
    assert.match(page, /Record attendance/)
    assert.match(page, /Submit youth monthly report/)
    assert.match(page, /Submit church quarterly report/)
    assert.match(page, /Send event feedback/)
  })
})

describe('Sunday School attendance marks upsert without DELETE permission', () => {
  it('marks present/absent via create/update only', () => {
    const route = read(
      'apps/web/server/api/sunday-school/registers/[id]/attendance.post.ts',
    )
    assert.doesNotMatch(route, /deleteItem/)
    assert.match(route, /updateItem/)
    assert.match(route, /existingByPerson/)
    assert.match(route, /present: false/)
    assert.match(route, /sunday_school_attendance', 'create'/)
  })
})

describe('Telegram report mode, reminder idempotency and mini app hardening', () => {
  it('per-person Telegram report mode gates reports and supports youth-only mode', () => {
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261219_0225_telegram_report_mode.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/170_telegram_report_mode.sql')))
    const recipients = read('apps/web/server/utils/telegram-recipients.ts')
    assert.match(recipients, /normalizeReportMode/)
    assert.match(recipients, /telegram_report_mode/)
    assert.match(recipients, /youthOnly/)
    assert.match(recipients, /userHasStaffRole/)
    const report = read('apps/web/server/utils/pastor-report.ts')
    assert.match(report, /youthPersonIds/)
    assert.match(report, /youthOnly/)
    assert.match(report, /youth_service/)
    const patch = read('apps/web/server/api/people/[id].patch.ts')
    assert.match(patch, /telegram_report_mode/)
    assert.match(patch, /youth_only/)
    const page = read('apps/web/pages/people/[id].vue')
    assert.match(page, /telegramReportMode/)
    assert.match(page, /Youth-only report/)
    assert.match(page, /No Telegram reports/)
  })

  it('daily reminders send separately per item and are idempotent per day', () => {
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261219_0226_daily_reminder_deliveries.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/171_daily_reminder_deliveries.sql')))
    const cron = read('apps/web/server/api/cron/daily-reminders.post.ts')
    assert.match(cron, /daily_reminder_deliveries/)
    assert.match(cron, /const delivered = new Set/)
    assert.match(cron, /already_sent_today/)
    assert.match(cron, /reminder\.itemKey \?\? reminder\.kind/)
    assert.match(cron, /item_key: reminder\.itemKey \?\? reminder\.kind/)
  })

  it('submission copies fall back to email when Telegram chat is missing', () => {
    const notify = read('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /sendBranchSubmissionEmails/)
    assert.match(notify, /emails: string\[\]/)
    assert.match(notify, /emails\.add/)
    assert.match(notify, /NUXT_SMTP_HOST/)
    assert.match(notify, /transporter\.sendMail/)
  })

  it('mini app preserves reporter phone, supports feedback questions/branch and touch targets', () => {
    const youth = read('apps/web/server/api/telegram/mini/youth-report.post.ts')
    assert.match(youth, /reporterPhone/)
    assert.match(youth, /fields: \x27phone\x27/)
    const feedback = read('apps/web/server/api/telegram/mini/feedback.post.ts')
    assert.match(feedback, /answers/)
    assert.match(feedback, /feedback_questions/)
    assert.match(feedback, /feedback_already_submitted/)
    const mini = read('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /feedbackQuestions/)
    assert.match(mini, /branchId/)
    const page = read('apps/web/pages/telegram/app.vue')
    assert.match(page, /min-h-11/)
    assert.match(page, /selectedFeedbackEvent/)
    assert.match(page, /feedbackQuestions/)
  })
})

describe('Telegram report mode decoupling, tel links and event audience', () => {
  it('keeps mini app access when report delivery is disabled', () => {
    const recipients = read('apps/web/server/utils/telegram-recipients.ts')
    assert.match(recipients, /reportEligible/)
    assert.match(recipients, /reportMode/)
    assert.match(recipients, /mini app still works/)
    const cron = read('apps/web/server/api/cron/pastor-report.post.ts')
    assert.match(cron, /filter\(\(recipient\) => recipient\.reportEligible\)/)
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /Telegram reports are disabled for this account/)
  })

  it('adds branch pastor/zone phone contacts as tappable tel links', () => {
    const notify = read('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /telHref/)
    assert.match(notify, /BranchSubmissionContact/)
    assert.match(notify, /roleByPerson/)
    assert.match(notify, /parse_mode: 'Markdown'/)
    assert.match(notify, /\[\$\{contact\.phone\}\]\(\$\{telHref\(contact\.phone\)\}\)/)
  })

  it('adds explicit youth-only event audience', () => {
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261219_0227_event_audience.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/172_event_audience.sql')))
    const schema = read('packages/shared/src/schemas/event.ts')
    assert.match(schema, /audience: z\.enum\(\['all', 'youth'\]\)/)
    const form = read('apps/web/components/EventFormModal.vue')
    assert.match(form, /Youth only/)
    const report = read('apps/web/server/utils/pastor-report.ts')
    assert.match(report, /audience: \{ _eq: 'youth' \}/)
  })
})
