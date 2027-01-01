import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

const GROUP_DASHBOARDS = {
  office: 'apps/web/pages/office/dashboard.vue',
  events: 'apps/web/pages/events/index.vue',
  reports: 'apps/web/pages/reports/index.vue',
  sunday_school: 'apps/web/pages/sunday-school/index.vue',
  finance: 'apps/web/pages/finance/index.vue',
  outreach: 'apps/web/pages/outreach/dashboard.vue',
  welfare: 'apps/web/pages/welfare/dashboard.vue',
  departments: 'apps/web/pages/departments/index.vue',
  youth: 'apps/web/pages/youth/dashboard.vue',
  admin: 'apps/web/pages/admin/dashboard.vue',
}

describe('section hubs (every sidebar group works like PEOPLE)', () => {
  it('every group header links to its hub dashboard', () => {
    const src = codeOf('apps/web/utils/navigation.ts')
    for (const [group, route] of [
      ['office', '/office/dashboard'],
      ['events', '/events'],
      ['reports', '/reports'],
      ['sunday_school', '/sunday-school'],
      ['finance', '/finance'],
      ['people', '/people/dashboard'],
      ['welfare', '/welfare/dashboard'],
      ['outreach', '/outreach/dashboard'],
      ['departments', '/departments'],
      ['youth', '/youth/dashboard'],
      ['admin', '/admin/dashboard'],
      ['dashboard', '/dashboard'],
    ]) {
      assert.match(
        src,
        new RegExp(`key: '${group}'[\\s\\S]*?to: '${route.replaceAll('/', '\\/')}'`),
        `${group} should link to ${route}`,
      )
    }
  })

  it('the shared tab bar renders Dashboard first, then permitted items', () => {
    const src = codeOf('apps/web/components/SectionHubTabs.vue')
    assert.match(src, /label: 'Dashboard'/)
    assert.match(src, /NAVIGATION/)
    assert.match(src, /permissions\.can/)
    assert.match(src, /active/)
  })

  for (const [group, page] of Object.entries(GROUP_DASHBOARDS)) {
    it(`${group} has a dashboard page with live data`, () => {
      assert.ok(existsSync(path.join(root, page)), `${page} exists`)
      const src = codeOf(page)
      assert.match(src, /PageHeader/, `${page} has a header`)
      if (group === 'youth') {
        assert.match(src, /YouthHubTabs/, `${page} marks its hub`)
      } else if (group === 'finance') {
        assert.match(src, /FinanceHubTabs/, `${page} marks its hub`)
      } else {
        assert.match(src, new RegExp(`group="${group}"`), `${page} marks its hub`)
      }
      if (group === 'finance') {
        assert.match(
          codeOf('apps/web/components/FinanceDashboardView.vue'),
          /api\.get/,
          `${page} reads live endpoints`,
        )
      } else {
        assert.match(src, /api\.get/, `${page} reads live endpoints`)
      }
      assert.match(src, /definePageMeta/, `${page} is staff-gated`)
    })
  }

  it('the people hub tab bar includes the dashboard', () => {
    assert.match(
      codeOf('apps/web/components/PeopleHubTabs.vue'),
      /to: '\/people\/dashboard'/,
    )
  })
})

describe('section hub tabs on list pages', () => {
  for (const [page, group, active] of [
    ['apps/web/pages/minutes/index.vue', 'office', '/minutes'],
    ['apps/web/pages/tasks/index.vue', 'office', '/tasks'],
    ['apps/web/pages/marriage/index.vue', 'office', '/marriage'],
    ['apps/web/pages/funerals/index.vue', 'office', '/funerals'],
    ['apps/web/pages/finance/index.vue', 'finance', '/finance'],
    ['apps/web/pages/avs.vue', 'outreach', '/avs'],
    ['apps/web/pages/visitors/index.vue', 'welfare', '/visitors'],
    ['apps/web/pages/welfare/index.vue', 'welfare', '/welfare'],
    ['apps/web/pages/sunday-school/index.vue', 'sunday_school', 'dashboard'],
    ['apps/web/pages/blessings/index.vue', 'reports', '/blessings'],
    ['apps/web/pages/campus/attendance.vue', 'youth', '/campus'],
    ['apps/web/pages/youth/index.vue', 'youth', '/youth'],
    ['apps/web/pages/events/index.vue', 'events', '/events'],
    ['apps/web/pages/services/index.vue', 'office', '/services'],
    ['apps/web/pages/campaigns/index.vue', 'admin', '/campaigns'],
    ['apps/web/pages/tags.vue', 'admin', '/tags'],
    ['apps/web/pages/workers/claims.vue', 'office', '/workers'],
    ['apps/web/pages/workers/index.vue', 'office', '/workers'],
  ]) {
    it(`${page} sits under its hub tab`, () => {
      const src = codeOf(page)
      if (group === 'youth') {
        assert.match(src, /<YouthHubTabs/)
      } else if (group === 'finance') {
        assert.match(src, /<FinanceHubTabs/)
      } else {
        assert.match(
          src,
          new RegExp(
            `<SectionHubTabs group="${group}" active="${active.replaceAll('/', '\\/')}"`,
          ),
        )
      }
    })
  }

  it('hub tabs sit outside the page header, never in its action slot', () => {
    for (const page of [
      'apps/web/pages/dashboard.vue',
      'apps/web/pages/minutes/index.vue',
      'apps/web/pages/visitors/index.vue',
      'apps/web/pages/welfare/index.vue',
    ]) {
      const src = codeOf(page)
      const tab = src.indexOf('<SectionHubTabs')
      const close = src.indexOf('</PageHeader>')
      assert.ok(tab !== -1, `${page} has hub tabs`)
      if (close !== -1) assert.ok(tab > close, `${page} tabs render below the header`)
    }
  })
})
