/**
 * Batch 77 contract — Finance, Telegram, Automation checklists, Approval Flow.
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

describe('batch 77 — finance summary, dashboard, returns and hub tabs', () => {
  it('formats comma-separated money values and adds the combined total card', () => {
    const view = codeOf('apps/web/components/FinanceSummaryView.vue')
    assert.match(view, /replace\(\/,\/g, ''\)/)
    assert.match(view, /combined_total/)
    assert.match(
      view,
      /Tithes & offering \+ intervention \+ Faith City \+ savings \+ area project/,
    )
    const helper = codeOf('apps/web/server/utils/weca-summary.ts')
    assert.match(helper, /income_total/)
    assert.match(helper, /combined_total/)
    assert.match(helper, /branch_financial_records/)
  })

  it('dashboard chart has a selectable window instead of a fixed month', () => {
    const view = codeOf('apps/web/components/FinanceDashboardView.vue')
    assert.match(view, /granularity/)
    assert.match(view, /granularityOptions/)
    assert.match(view, /type="month"/)
    assert.match(view, /summaryQuery/)
    assert.match(view, /replace\(\/,\/g, ''\)/)
    assert.match(view, /WECA summary/)
  })

  it('opening an existing return is idempotent instead of a unique collision', () => {
    const route = codeOf('apps/web/server/api/finance/returns/index.post.ts')
    assert.match(route, /existing/)
    assert.match(route, /scopeFilter\(scope\)/)
    assert.match(route, /existing: true/)
  })

  it('removes the duplicate higher finance tab row, keeping the in-page row', () => {
    const page = codeOf('apps/web/pages/finance/index.vue')
    assert.doesNotMatch(page, /SectionHubTabs/)
    assert.match(page, /FinanceHubTabs/)
    const tabs = codeOf('apps/web/components/FinanceHubTabs.vue')
    assert.match(tabs, /aria-label="Finance pages"/)
    assert.match(tabs, /aria-label="Finance group pages"/)
  })
})

describe('batch 77 — Telegram recent chats show portal name (Telegram name)', () => {
  it('telegram-updates resolves portal names and formats both names', () => {
    const route = codeOf('apps/web/server/api/admin/telegram-updates.get.ts')
    assert.match(route, /resolvePortalNames/)
    assert.match(route, /portalName/)
    assert.match(route, /telegramName/)
    assert.match(route, /\(.*\)/)
    assert.match(route, /chatListLabel/)
    const links = codeOf('apps/web/pages/admin/telegram-links.vue')
    assert.match(links, /account\.chat_label/)
  })
})

describe('batch 77 — automation checklist editing (0272)', () => {
  it('migration + shared schema define editable checklist overrides', () => {
    const migration =
      'services/directus/schema/migrations/20261223_0272_task_template_overrides.sql'
    const down =
      'services/directus/schema/migrations/rollback/20261223_0272_task_template_overrides.down.sql'
    assert.ok(existsSync(path.join(root, migration)))
    assert.ok(existsSync(path.join(root, down)))
    const sql = read(migration)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS task_template_overrides/)
    assert.match(sql, /steps\s+jsonb NOT NULL/)
    const shared = codeOf('packages/shared/src/schemas/task-templates.ts')
    assert.match(shared, /taskTemplateUpdateSchema/)
    assert.match(shared, /dueOffsetDays/)
  })

  it('GET/PATCH template routes, override util and from-template read overrides', () => {
    for (const route of [
      'apps/web/server/api/tasks/templates.get.ts',
      'apps/web/server/api/tasks/templates/[id].patch.ts',
      'apps/web/server/utils/task-templates.ts',
    ]) {
      assert.ok(existsSync(path.join(root, route)), route)
    }
    assert.match(
      codeOf('apps/web/server/api/tasks/templates.get.ts'),
      /loadEffectiveTaskTemplates/,
    )
    const patch = codeOf('apps/web/server/api/tasks/templates/[id].patch.ts')
    assert.match(patch, /taskTemplateUpdateSchema/)
    assert.match(patch, /requireCan\(scope, 'tasks', 'update'\)/)
    assert.match(patch, /task_template_overrides/)
    assert.match(
      codeOf('apps/web/server/api/tasks/from-template.post.ts'),
      /loadEffectiveTaskTemplates/,
    )
  })

  it('automations studio loads editable checklists and saves edits', () => {
    const page = codeOf('apps/web/pages/automations.vue')
    assert.match(page, /\/api\/tasks\/templates/)
    assert.match(page, /checklistTemplates/)
    assert.match(page, /openChecklistEdit/)
    assert.match(page, /saveChecklistEdit/)
    assert.match(
      page,
      /api\.patch\(`\/api\/tasks\/templates\/\$\{editTemplateId\.value\}`/,
    )
    assert.match(page, /Add step/)
    assert.match(page, /Remove step/)
  })
})

describe('batch 77 — Approval Flow worker claim matching', () => {
  it('loads claim candidates and approves with person_id or opens a match modal', () => {
    const page = codeOf('apps/web/pages/admin/approvals.vue')
    assert.match(page, /\/api\/workers\/claims\/\$\{item\.sourceId\}/)
    assert.match(page, /candidates/)
    assert.match(page, /person_id/)
    assert.match(page, /claimMatchOpen/)
    assert.match(page, /submitClaimMatch/)
    assert.match(page, /Match worker record/)
  })
})
