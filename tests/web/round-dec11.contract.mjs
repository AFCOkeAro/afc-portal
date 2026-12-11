/**
 * Round Dec-11 contract tests — celebrations with ages, visitor + person comms,
 * funerals filters, kiosk branch, page sizes.
 *
 * Pure node:test, no dependencies. Pins the new behavior so a later edit
 * cannot silently revert it.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('turning age travels as an integer, never a DOB', () => {
  it('dashboard items carry turning_age', () => {
    const src = read('apps/web/types/portal.ts')
    const start = src.indexOf('interface DashboardCelebrationItem')
    assert.notEqual(start, -1)
    const block = src.slice(start, src.indexOf('}', start))
    assert.match(block, /turning_age: number \| null/)
    assert.doesNotMatch(block, /date_of_birth/)
  })
  it('dashboard server computes turning_age in both halves', () => {
    const src = read('apps/web/server/api/dashboard.get.ts')
    assert.match(src, /turningAgeAt\(/)
    assert.match(src, /turning_age: turningAgeAt\(String\(row\.date_of_birth/)
  })
  it('calendar collectors attach turning_age at projection time', () => {
    const src = read('apps/web/server/utils/people-celebrations.ts')
    assert.match(src, /export function turningAge\(/)
    assert.match(src, /turning_age: turningAge\(birthYear, iso\)/)
    assert.match(src, /turning_age: turningAge\(weddingYear, iso\)/)
  })
  it('shared CalendarItem allows turning_age', () => {
    const src = read('packages/shared/src/office-feed.ts')
    assert.match(src, /turning_age\?: number \| null/)
  })
  it('bell and dashboard render the age, never the birth year', () => {
    const bell = read('apps/web/components/NotificationBell.vue')
    assert.match(bell, /turns \$\{/)
    const dash = read('apps/web/pages/dashboard.vue')
    assert.match(dash, /turns \$\{/)
  })
})

describe('auto celebration lists', () => {
  it('auto route gates on celebrations read and filters by branch/zone', () => {
    const src = read('apps/web/server/api/celebrations/auto.get.ts')
    assert.match(src, /requireCan\(scope, 'celebrations', 'read'\)/)
    assert.match(src, /collectBirthdayItems/)
    assert.match(src, /collectWeddingAnniversaryItems/)
    assert.match(src, /zoneBranchIds/)
  })
  it('celebrations page has feed/birthdays/anniversaries tabs', () => {
    const src = read('apps/web/pages/celebrations/index.vue')
    assert.match(src, /activeTab/)
    assert.match(src, /autoRows/)
    assert.match(src, /\/api\/celebrations\/auto/)
  })
})

describe('visitor messaging', () => {
  it('route gates on visitors update and audits the send', () => {
    const src = read('apps/web/server/api/visitors/[id]/message.post.ts')
    assert.match(src, /requireCan\(scope, 'visitors', 'update'\)/)
    assert.match(src, /logCommsSend/)
    assert.match(src, /visitor_whatsapp_template_pending/)
  })
  it('detail page has the message composer', () => {
    const src = read('apps/web/pages/visitors/[id].vue')
    assert.match(src, /sendVisitorMessage/)
  })
})

describe('person comms history', () => {
  it('endpoint scopes to the persons contacts', () => {
    const src = read('apps/web/server/api/people/[id]/communications.get.ts')
    assert.match(src, /requireCan\(scope, 'communications', 'read'\)/)
    assert.match(src, /communication_recipients/)
  })
  it('detail page has the communications section', () => {
    const src = read('apps/web/pages/people/[id].vue')
    assert.match(src, /personComms/)
  })
})

describe('funerals list filters', () => {
  it('API filters by branch/stage with an allowlisted sort', () => {
    const src = read('apps/web/server/api/funerals/index.get.ts')
    assert.match(src, /stage: \{ _eq: stage \}/)
    assert.match(src, /SORTS\[sortParam\]/)
  })
  it('page has branch/stage/sort controls', () => {
    const src = read('apps/web/pages/funerals/index.vue')
    assert.match(src, /listBranch/)
    assert.match(src, /listStage/)
    assert.match(src, /listSort/)
  })
})

describe('picker dismiss plus page sizes plus kiosk branch plus retry', () => {
  it('UserPicker closes on outside click and Escape', () => {
    const src = read('apps/web/components/UserPicker.vue')
    assert.match(src, /pointerdown/)
    assert.match(src, /Escape/)
  })
  it('people list offers 10/20/50/100 page sizes', () => {
    const src = read('apps/web/pages/people/index.vue')
    assert.match(src, /PAGE_SIZES = \[10, 20, 25, 50, 100\]/)
  })
  it('kiosk candidates carry branch names', () => {
    const src = read('apps/web/pages/events/[id]/kiosk.vue')
    assert.match(src, /branch_name/)
  })
  it('visitor assign retries an unavailable registry', () => {
    const src = read('apps/web/pages/visitors/[id].vue')
    assert.match(src, /retry = true/)
  })
})
