/**
 * Notifications centre contract (restructure Phase 2).
 *
 * Dedicated page over the same permission-scoped feeds as the header bell:
 * overdue newcomer follow-ups, events today, upcoming celebrations and
 * announcements. The bell links to it, the Dashboard hub carries it, and
 * direct access stays permission-scoped per source.
 *
 * Run: node --experimental-strip-types --test tests/web/notifications-centre.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { computeUnread, todayKey, isOverdueFollowUp } =
  await import('../../apps/web/utils/headerNotifications.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const exists = (rel) => existsSync(path.join(root, rel))

const page = read('apps/web/pages/notifications.vue')
const bell = read('apps/web/components/NotificationBell.vue')
const nav = read('apps/web/utils/navigation.ts')

describe('Notifications centre page', () => {
  it('exists as a staff route in the Dashboard hub', () => {
    assert.ok(exists('apps/web/pages/notifications.vue'))
    assert.match(page, /definePageMeta\(\{ middleware: 'staff' \}\)/)
    assert.match(page, /<SectionHubTabs group="dashboard" active="\/notifications" \/>/)
  })

  it('loads every source under its own read gate with scoped requests', () => {
    assert.match(page, /permissions\.can\(COLLECTIONS\.visitors, 'read'\)/)
    assert.match(page, /permissions\.can\(COLLECTIONS\.celebrations, 'read'\)/)
    assert.match(page, /permissions\.can\(COLLECTIONS\.announcements, 'read'\)/)
    assert.match(page, /permissions\.can\(COLLECTIONS\.events, 'read'\)/)
    assert.match(page, /\.get<Paginated<VisitorRow>>\('\/api\/visitors'/)
    assert.match(page, /status: 'open', limit: 100/)
    assert.match(page, /isOverdueFollowUp\(row\.next_follow_up_date, today\)/)
    assert.match(page, /\/api\/celebrations\/calendar/)
    assert.match(page, /to\.setDate\(to\.getDate\(\) \+ 14\)/)
    assert.match(page, /\/api\/calendar/)
    assert.match(page, /item_type: 'event'/)
    assert.match(page, /\/api\/announcements/)
    assert.match(page, /limit: 50/)
  })

  it('offers section tabs including all four notification families', () => {
    for (const key of ['all', 'followups', 'events', 'celebrations', 'announcements']) {
      assert.match(page, new RegExp(`key: '${key}'`))
    }
    assert.match(page, /aria-label="Notification sections"/)
    assert.match(page, /activeTab === tab\.key \? 'soft' : 'ghost'/)
    assert.match(page, /@click="activeTab = tab\.key"/)
  })

  it('uses the shared seen-state helpers and marks viewed items seen', () => {
    assert.match(page, /notificationsSeenKey/)
    assert.match(page, /computeUnread/)
    assert.match(page, /latestTimestamp/)
    assert.match(page, /localStorage\.setItem\(notificationsSeenKey\(id\), now\)/)
    assert.match(page, /if \(userId\.value\) writeSeenNow\(userId\.value\)/)
    assert.match(page, /lastSeenAt\.value = readStoredSeen/)
  })

  it('shows a refresh action and empty states without polling', () => {
    assert.match(page, /label="Refresh"/)
    assert.match(page, /@click="refresh"/)
    assert.match(page, /You’re all caught up/)
    assert.match(page, /No notification sources/)
    assert.doesNotMatch(page, /setInterval|setTimeout/)
  })
})

describe('Bell and navigation wiring', () => {
  it('links the header bell to the notification centre', () => {
    assert.match(bell, /to="\/notifications"/)
    assert.match(bell, /label="Open notification centre"/)
  })

  it('adds Notifications under Dashboard and allows direct centre access', () => {
    assert.match(
      nav,
      /label: 'Notifications',\s*\n\s*to: '\/notifications',\s*\n\s*icon: 'i-lucide-bell',\s*\n\s*requires: \['people', 'read'\],\s*\n\s*group: 'dashboard'/,
    )
    assert.match(nav, /path === '\/no-access'[\s\S]{0,300}path === '\/notifications'/)
  })
})

describe('shared notification helpers still behave', () => {
  it('detects overdue follow-ups and clears unread after seeing', () => {
    assert.equal(isOverdueFollowUp('2026-12-22', '2026-12-23'), true)
    assert.equal(isOverdueFollowUp('2026-12-23', '2026-12-23'), false)
    assert.equal(isOverdueFollowUp(null, '2026-12-23'), false)
    assert.equal(todayKey(new Date(2026, 11, 23)), '2026-12-23')
    assert.equal(computeUnread(2, '2026-12-23T10:00:00Z', '2026-12-23T11:00:00Z'), false)
    assert.equal(computeUnread(2, '2026-12-23T12:00:00Z', '2026-12-23T11:00:00Z'), true)
  })
})
