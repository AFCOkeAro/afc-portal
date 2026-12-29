import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('rich markdown editor (single rich mode)', () => {
  it('edits rich, saves markdown, with undo/redo', () => {
    const src = codeOf('apps/web/components/MinutesBodyEditor.vue')
    assert.match(src, /contenteditable="true"/)
    assert.match(src, /function undo/)
    assert.match(src, /function redo/)
    assert.match(src, /richToMarkdown/)
    assert.match(src, /renderMarkdownSafe/)
    assert.match(src, /Show saved markdown/)
    assert.doesNotMatch(src, /MODES/)
  })
})
describe('rich dashboards (chart kit, no new dependencies)', () => {
  for (const comp of [
    'apps/web/components/ScoreCard.vue',
    'apps/web/components/BarChart.vue',
    'apps/web/components/DonutChart.vue',
    'apps/web/components/TrendChart.vue',
    'apps/web/components/FunnelBar.vue',
    'apps/web/components/ProgressMeter.vue',
    'apps/web/utils/charts.ts',
  ]) {
    it(`${comp} exists and is dependency-free SVG`, () => {
      assert.ok(existsSync(path.join(root, comp)), `${comp} exists`)
      if (comp.endsWith('.vue')) {
        assert.match(codeOf(comp), /<svg|<div/)
        assert.doesNotMatch(codeOf(comp), /from '[^']*(chart\.js|d3|echarts|plotly|vega|highcharts)[^']*'/i)
      }
    })
  }

  it('people dashboard charts gender, age, branches and verification', () => {
    const src = codeOf('apps/web/pages/people/dashboard.vue')
    assert.match(src, /<DonutChart[\s\S]*?:segments="genderSegments"/)
    assert.match(src, /<BarChart[\s\S]*?:items="ageItems"/)
    assert.match(src, /<BarChart[\s\S]*?:items="branchItems"/)
    assert.match(src, /<ProgressMeter[\s\S]*?segments="profileSegments"/)
    assert.match(src, /<ScoreCard/)
  })

  it('main dashboard scores every metric and trends attendance', () => {
    const src = codeOf('apps/web/pages/dashboard.vue')
    assert.match(src, /<ScoreCard/)
    assert.match(src, /<TrendChart/)
    assert.match(src, /trendValues/)
  })

  it('welfare dashboard funnels newcomers and composes the caseload', () => {
    const src = codeOf('apps/web/pages/welfare/dashboard.vue')
    assert.match(src, /<FunnelBar[\s\S]*?:steps="funnelSteps"/)
    assert.match(src, /\/api\/visitors\/funnel/)
    assert.match(src, /<DonutChart[\s\S]*?:segments="composition"/)
  })

  it('finance dashboard bars the monthly WECA stack', () => {
    const src = codeOf('apps/web/components/FinanceDashboardView.vue')
    assert.match(src, /<BarChart[\s\S]*?:items="wecaItems"/)
    assert.match(src, /mf_total/)
  })

  for (const [page, chart] of [
    ['apps/web/pages/office/dashboard.vue', '<FunnelBar'],
    ['apps/web/pages/family/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/outreach/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/worship/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/youth/dashboard.vue', '<ScoreCard'],
    ['apps/web/pages/events/index.vue', '<DonutChart'],
    ['apps/web/pages/communications/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/admin/dashboard.vue', '<DonutChart'],
  ]) {
    it(`${page} composes its hub with a chart`, () => {
      assert.match(codeOf(page), new RegExp(chart.replace('<', '<')))
    })
  }
})
