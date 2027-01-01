/**
 * Batch 165 contract — Telegram brand refresh + Leader/Assistant QA fixes.
 *
 * Run: node --test tests/web/20270101-batch165-telegram-role-audit.contract.mjs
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

describe('batch 165 — Telegram brand refresh', () => {
  it('uses AFC navy/gold and restrained section themes instead of rainbow gradients', () => {
    const app = read('apps/web/pages/telegram/app.vue')
    assert.match(app, /from-afc-950 via-afc-900 to-afc-800/)
    assert.match(app, /bg-afc-800 text-afc-gold-300/)
    assert.match(app, /bg-afc-gold-500 text-afc-950/)
    assert.match(app, /bg-emerald-700 text-white/)
    assert.match(app, /bg-slate-700 text-afc-gold-300/)
    assert.match(app, /bg-slate-50 p-3/)
    assert.doesNotMatch(app, /from-rose-500 to-orange-500/)
    assert.doesNotMatch(app, /from-fuchsia-500 to-pink-500/)
    assert.doesNotMatch(app, /from-lime-500 to-green-600/)
    assert.match(app, /i-lucide-church/)
  })
})

describe('batch 165 — positional member access', () => {
  it('uses the server token for positional-only portal reads', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(
      portal,
      /const serverToken = String\(config\.directusServerToken \?\? ''\)/,
    )
    assert.match(portal, /const token = positionalOnly\s*\?\s*serverToken/)
    assert.match(portal, /const lookupToken = serverToken \|\| token/)
  })

  it('blocks assistants from leader changes and self-promotion server-side', () => {
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/utils/positional-member-policy.ts')),
    )
    const policy = codeOf('apps/web/server/utils/positional-member-policy.ts')
    assert.match(policy, /assertPositionalMemberChange/)
    assert.match(policy, /assertPositionalMemberUnlink/)
    assert.match(policy, /Assistants cannot assign the Leader role/)
    assert.match(policy, /Assistants cannot change their own role/)
    assert.match(policy, /Assistants cannot remove the Leader/)
    assert.match(
      codeOf('apps/web/server/api/departments/[id]/members.post.ts'),
      /assertPositionalMemberChange\(event, scope, id, personId, role\)/,
    )
    assert.match(
      codeOf('apps/web/server/api/departments/[id]/members.delete.ts'),
      /assertPositionalMemberUnlink\(event, scope, id, parsed\.data\.person\)/,
    )
    const page = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(page, /useConfirmDialog\(\)/)
    assert.match(page, /isPositionalAssistant/)
    assert.match(page, /options\.filter\(\(option\) => option\.value !== 'leader'\)/)
    assert.match(page, /confirmAction\(\{\s*\n?\s*title: 'Change member role\?'/)
  })

  it('removes department create/update leakage from the purse module', () => {
    const modules = codeOf('apps/web/server/utils/position-modules.ts')
    const purseStart = modules.indexOf("key: 'purse'")
    assert.notEqual(purseStart, -1)
    const purseEnd = modules.indexOf("key: 'guides'", purseStart)
    const purseBlock = modules.slice(purseStart, purseEnd)
    assert.doesNotMatch(purseBlock, /g\('departments', 'create'\)/)
    assert.doesNotMatch(purseBlock, /g\('departments', 'update'\)/)
    assert.match(
      codeOf('apps/web/server/api/departments/index.post.ts'),
      /positionalOnly/,
    )
    const patch = codeOf('apps/web/server/api/departments/[id].patch.ts')
    assert.match(patch, /positionalDepartmentAllows\(scope, id, 'purse'\)/)
    assert.match(
      codeOf('apps/web/pages/departments/index.vue'),
      /!permissions\.positionalOnly\.value/,
    )
  })

  it('defaults positional routing to deny and filters the shell navigation', () => {
    const guard = codeOf('apps/web/utils/positional-modules.ts')
    assert.match(
      guard,
      /if \(clean === '\/member' \|\| clean === '\/member\/profile' \|\| clean === '\/no-access'\)/,
    )
    assert.match(guard, /return false\s*\n\}/)
    const layout = codeOf('apps/web/layouts/default.vue')
    assert.match(layout, /positionalRouteAllowed/)
    assert.match(layout, /if \(!permissions\.positionalOnly\.value\) return visible/)
    assert.match(
      layout,
      /items: group\.items\.filter\(\(item\) => positionalRouteAllowed\(item\.to, capabilities\)\)/,
    )
  })

  it('explains missing member modules and resolves Leader/Assistant labels', () => {
    const member = codeOf('apps/web/pages/member/index.vue')
    assert.match(member, /Your portal modules are not enabled yet/)
    assert.match(member, /moduleLoadFailed/)
    const modules = codeOf('apps/web/server/utils/position-modules.ts')
    assert.match(modules, /departmentRoleLabels/)
    assert.match(
      codeOf('apps/web/server/utils/positional-module-links.ts'),
      /access\.departmentRoleLabels/,
    )
    assert.match(
      codeOf('apps/web/server/utils/telegram-mini-access.ts'),
      /positionalRoleLabels/,
    )
    assert.match(
      codeOf('apps/web/server/utils/telegram-mini-access.ts'),
      /positionalAccess\.departmentRoleLabels/,
    )
  })
})

describe('batch 165 — finance and registration dead-end fixes', () => {
  it('gates Event Finance on event_expenses read and hides restricted finance UI', () => {
    assert.match(
      codeOf('apps/web/utils/navigation.ts'),
      /label: 'Event Finance'[\s\S]{0,150}requires: \['event_expenses', 'read'\]/,
    )
    const tabs = codeOf('apps/web/components/FinanceHubTabs.vue')
    assert.match(tabs, /COLLECTIONS\.eventExpenses, 'read'/)
    assert.match(tabs, /canBranchFinance/)
    const finance = codeOf('apps/web/pages/finance/index.vue')
    assert.match(finance, /Finance dashboard is restricted/)
    assert.match(finance, /canBranchFinance/)
    const eventFinance = codeOf('apps/web/pages/finance/event-finance.vue')
    assert.match(eventFinance, /Event Finance is restricted/)
    assert.match(eventFinance, /eventExpenses, 'read'/)
  })

  it('gives registration assistants a direct action and hides 403 report/forms calls', () => {
    assert.match(codeOf('apps/web/pages/dashboard.vue'), /Registration \/ check-in/)
    assert.match(
      codeOf('apps/web/pages/events/index.vue'),
      /permissions\.can\(COLLECTIONS\.eventFeedback, 'read'\)/,
    )
    const event = codeOf('apps/web/pages/events/[id].vue')
    assert.match(event, /sub === 'Feedback'/)
    assert.match(event, /permissions\.can\(COLLECTIONS\.eventFeedback, 'read'\)/)
    assert.match(event, /permissions\.can\(COLLECTIONS\.eventExpenses, 'read'\)/)
    assert.match(
      codeOf('apps/web/pages/forms.vue'),
      /permissions\.can\(COLLECTIONS\.customForms, 'read'\)/,
    )
  })
})
