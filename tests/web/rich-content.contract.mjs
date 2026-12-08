import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('rich markdown editor (preview-first)', () => {
  it('the editor defaults to rendered preview with split and markdown views', () => {
    const src = codeOf('apps/web/components/MinutesBodyEditor.vue')
    assert.match(src, /const mode = ref<Mode>\('preview'\)/)
    assert.match(src, /'split'/)
    assert.match(src, /'markdown'/)
    assert.match(src, /renderMarkdownSafe/)
  })

  it('preview is readable with a path into editing', () => {
    const src = codeOf('apps/web/components/MinutesBodyEditor.vue')
    assert.match(src, /Nothing to preview yet/)
    assert.match(src, /label="Edit"/)
  })

  for (const page of [
    'apps/web/pages/minutes/new.vue',
    'apps/web/pages/departments/[id].vue',
  ]) {
    it(`${page} edits markdown through the shared editor`, () => {
      assert.match(codeOf(page), /<MinutesBodyEditor/)
    })
  }

  it('event planning minutes use the shared editor, not a local renderer', () => {
    const src = codeOf('apps/web/pages/events/[id].vue')
    assert.match(src, /<MinutesBodyEditor/)
    assert.match(src, /textarea-id="event-minute-body"/)
    assert.doesNotMatch(src, /function escapeMinute/)
    assert.doesNotMatch(src, /function renderMarkdown/)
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
    const src = codeOf('apps/web/pages/finance/dashboard.vue')
    assert.match(src, /<BarChart[\s\S]*?:items="wecaItems"/)
    assert.match(src, /mf_total/)
  })

  for (const [page, chart] of [
    ['apps/web/pages/office/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/family/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/outreach/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/worship/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/youth/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/events/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/communications/dashboard.vue', '<DonutChart'],
    ['apps/web/pages/admin/dashboard.vue', '<DonutChart'],
  ]) {
    it(`${page} composes its hub with a chart`, () => {
      assert.match(codeOf(page), new RegExp(chart.replace('<', '<')))
    })
  }
})
