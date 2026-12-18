/**
 * Dec 2026 batch contract — household member branch/age, person status,
 * embedded department purse + funds toggle, area/zone admin access
 * management, newer import domains, and functional hardening status.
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

describe('household members show branch and age', () => {
  it('renders branch and age in both the key people and family members lists', () => {
    const page = read('apps/web/pages/households/[id].vue')
    assert.ok(page.includes('member.branch_name'))
    assert.ok(page.includes('member.age'))
    assert.match(page, /branch_name \|\| 'No branch'/)
    assert.match(page, /Age not recorded/)
  })
})

describe('person status selector supports every lifecycle status', () => {
  it('exposes active/deceased/unknown/disciplined/left/archived and widens the fast path', () => {
    const page = codeOf('apps/web/pages/people/[id].vue')
    for (const status of ['deceased', 'unknown', 'disciplined', 'left', 'archived']) {
      assert.match(page, new RegExp(`value: '${status}'`))
    }
    const route = codeOf('apps/web/server/api/people/[id].patch.ts')
    for (const status of [
      'active',
      'archived',
      'deceased',
      'left',
      'unknown',
      'disciplined',
    ]) {
      assert.match(route, new RegExp(`'${status}'`))
    }
    assert.match(route, /setPersonStatus|PERSON_STATUS_VALUES/)
  })
})

describe('department purse embedded + per-group funds toggle', () => {
  it('has migration 0216 with funds_enabled default true and SQL test 161', () => {
    const migration =
      'services/directus/schema/migrations/20261218_0216_department_funds_enabled.sql'
    assert.ok(existsSync(path.join(root, migration)))
    const sql = read(migration)
    assert.match(
      sql,
      /ADD COLUMN IF NOT EXISTS funds_enabled boolean NOT NULL DEFAULT true/,
    )
    assert.ok(existsSync(path.join(root, 'tests/db/161_department_funds_enabled.sql')))
  })

  it('enforces funds_enabled on the purse APIs and reads/patch it on departments', () => {
    const util = read('apps/web/server/utils/department-purse.ts')
    assert.match(util, /ensureDepartmentFundsEnabled/)
    assert.match(util, /funds_disabled/)
    assert.match(util, /funds_enabled/)
    for (const route of [
      'apps/web/server/api/department-purse/accounts.post.ts',
      'apps/web/server/api/department-purse/transactions.get.ts',
      'apps/web/server/api/department-purse/transactions.post.ts',
      'apps/web/server/api/department-purse/transactions/[id].patch.ts',
      'apps/web/server/api/department-purse/transactions/[id].delete.ts',
      'apps/web/server/api/department-purse/transactions/receipt.get.ts',
      'apps/web/server/api/department-purse/approvers.get.ts',
    ]) {
      assert.match(codeOf(route), /ensureDepartmentFundsEnabled/, route)
    }
    assert.match(
      codeOf('apps/web/server/api/department-purse/accounts.get.ts'),
      /funds_enabled/,
    )
    assert.match(read('apps/web/server/api/departments/[id].patch.ts'), /funds_enabled/)
  })

  it('embeds the reusable purse panel in department detail and removes the sidebar link', () => {
    const detail = read('apps/web/pages/departments/[id].vue')
    assert.match(detail, /DepartmentPursePanel/)
    assert.match(detail, /setFundsEnabled/)
    assert.ok(existsSync(path.join(root, 'apps/web/components/DepartmentPursePanel.vue')))
    const nav = read('apps/web/utils/navigation.ts')
    assert.doesNotMatch(nav, /to: '\/department-purse'/)
    const legacy = read('apps/web/pages/department-purse.vue')
    assert.match(legacy, /navigateTo/)
    assert.match(legacy, /tab=purse/)
  })
})

describe('area and zone admins can view roles and assign covered users', () => {
  it('adds a dedicated viewer gate allowing super/area/zone admins', () => {
    const guard = codeOf('apps/web/server/utils/admin-guard.ts')
    assert.match(guard, /requireAccessViewer/)
    assert.match(guard, /role !== 'zone_admin'/)
  })

  it('lets area/zone admins read directus_users for the sidebar and reads routes', () => {
    const matrix = read('packages/shared/src/role-matrix.ts')
    const at = matrix.indexOf('[COLLECTIONS.users]')
    const cell = matrix.slice(at, at + 500)
    assert.match(cell, /area_admin: \[R,/)
    assert.match(cell, /zone_admin: \[R,/)
    for (const rel of [
      'apps/web/server/api/admin/roles-matrix.get.ts',
      'apps/web/server/api/admin/bundles.get.ts',
      'apps/web/server/api/admin/roles/index.get.ts',
      'apps/web/server/api/admin/module-managers.get.ts',
      'apps/web/server/api/admin/roles/[id]/permissions.get.ts',
    ]) {
      assert.match(codeOf(rel), /requireAccessViewer/, rel)
    }
  })

  it('scopes user listing and assignment to covered branches/zones', () => {
    const helper = read('apps/web/server/utils/access-coverage.ts')
    assert.match(helper, /coverageAllowsUser/)
    assert.match(helper, /coverageAllowsAssignment/)
    const get = codeOf('apps/web/server/api/admin/users/index.get.ts')
    assert.match(get, /requireAccessViewer/)
    assert.match(get, /coverageAllowsUser/)
    const patch = codeOf('apps/web/server/api/admin/users/[id].patch.ts')
    assert.match(patch, /requireAccessViewer/)
    assert.match(patch, /coverageAllowsAssignment/)
    assert.match(patch, /outside the branches you cover/)
    const post = codeOf('apps/web/server/api/admin/users/index.post.ts')
    assert.match(post, /requireAccessViewer/)
    assert.match(post, /coverageAllowsAssignment/)
    // zone admins may not mint higher roles
    assert.match(patch, /Zone admins can only assign branch-level roles/)
    assert.match(post, /Zone admins can only assign branch-level roles/)
  })

  it('reduces Roles tabs to three and explains modules/bundles/managers/roles/preview', () => {
    const ui = read('apps/web/pages/admin/roles.vue')
    assert.match(ui, /type TabId = 'reference' \| 'roles' \| 'people'/)
    for (const phrase of [
      'How access works (plain English)',
      'Modules',
      'Bundles',
      'Module managers',
      'Preview scope',
    ]) {
      assert.ok(ui.includes(phrase), phrase)
    }
    assert.doesNotMatch(ui, /label: 'Modules'/)
  })
})

describe('data import includes newer modules', () => {
  it('adds households, visitors and department_members domains to API and page', () => {
    const util = read('apps/web/server/utils/prior-year-import.ts')
    for (const domain of ['households', 'visitors', 'department_members']) {
      assert.match(util, new RegExp(`'${domain}'`))
    }
    const page = read('apps/web/pages/imports.vue')
    assert.match(page, /key: 'households'/)
    assert.match(page, /key: 'visitors'/)
    assert.match(page, /key: 'department_members'/)
    const templateRoute = read('apps/web/server/api/imports/[domain]/template.get.ts')
    assert.match(templateRoute, /households: 'households'/)
    assert.match(templateRoute, /visitors: 'visitors'/)
    assert.match(templateRoute, /department_members: 'people_departments'/)
  })
})

describe('hardening status is functional', () => {
  it('fixes pause-all payload and exposes live check outcomes + rate card', () => {
    const page = read('apps/web/pages/hardening/status.vue')
    assert.doesNotMatch(page, /body: \{ reason:/)
    assert.match(page, /reason: reason\.value/)
    assert.match(page, /disable_channels: disableChannels\.value/)
    assert.match(page, /Channel rate card/)
    assert.match(page, /isAreaAdmin/)
    const api = read('apps/web/server/api/hardening/status.get.ts')
    for (const key of [
      'endpoint_health',
      'schedule_health',
      'queue_depth',
      'tick_slo',
      'exclusions_audit',
    ]) {
      assert.match(api, new RegExp(key))
    }
    assert.match(api, /\/users\/me/)
    assert.match(api, /EXCLUSION_REASONS/)
  })

  it('compose loads the Telegram env file into web', () => {
    for (const compose of [
      'services/directus/compose.yml',
      'services/staging/compose.yml',
    ]) {
      const text = read(compose)
      assert.match(text, /env_file:/)
      assert.match(text, /path: \/etc\/afc-telegram\.env/)
      assert.match(text, /required: false/)
      assert.match(text, /NUXT_TELEGRAM_BOT_TOKEN/)
      assert.match(text, /NUXT_TELEGRAM_PASTOR_CHAT_IDS/)
    }
  })
})
