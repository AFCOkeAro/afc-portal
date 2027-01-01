import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 160 — data quality dashboard, coordinate templates and optional geocoding', () => {
  it('builds scoped missing coordinate, contact, duplicate and incomplete profile checks', () => {
    const util = read('apps/web/server/utils/data-quality.ts')
    for (const text of [
      'loadDataQualityReport',
      'loadMissingCoordinateItems',
      'missingProfileFields',
      'buildMissingContactItems',
      'buildDuplicateGroups',
      'buildIncompleteProfiles',
      'normalizePhone',
      'personDuplicateGroups',
      'householdDuplicateGroups',
    ]) {
      assert.ok(util.includes(text), `data quality util includes ${text}`)
    }
    for (const key of [
      'coordinates',
      'missingContacts',
      'duplicates',
      'incompleteProfiles',
      'byField',
    ]) {
      assert.ok(util.includes(key), `data quality report includes ${key}`)
    }
    const api = read('apps/web/server/api/admin/data-quality.get.ts')
    assert.ok(
      api.includes("requireCan(scope, 'people', 'read')"),
      'route gates on people read',
    )
    assert.ok(api.includes('loadDataQualityReport'), 'route loads data quality report')
    has('apps/web/utils/navigation.ts', "label: 'Data quality'")
    has('apps/web/utils/navigation.ts', "to: '/admin/data-quality'")
  })

  it('shows the data quality page with standard searchable, sortable, exportable tables', () => {
    existsSyncCheck('apps/web/pages/admin/data-quality.vue')
    const page = read('apps/web/pages/admin/data-quality.vue')
    for (const text of [
      'Data quality',
      '/api/admin/data-quality',
      'Missing coordinates',
      'Missing contacts',
      'Possible duplicate records',
      'Incomplete member profiles',
      'DataQualityTable',
      'Coordinate import template',
      'Missing coordinate CSV',
      'coordinateColumns',
      'contactColumns',
      'duplicateColumns',
      'incompleteColumns',
    ]) {
      assert.ok(page.includes(text), `data quality page includes ${text}`)
    }
    const table = read('apps/web/components/DataQualityTable.vue')
    for (const text of [
      'useColumnVisibility',
      'downloadCsv',
      'SortableTh',
      'ColumnVisibilityMenu',
      'Export CSV',
      'filterOptions',
      'sortBy',
      'exportCsv',
    ]) {
      assert.ok(table.includes(text), `data quality table includes ${text}`)
    }
    const helper = read('apps/web/utils/dataQualityTable.ts')
    assert.ok(helper.includes('DataQualityColumn'), 'column helper type exists')
  })

  it('adds coordinate import template and optional validated address geocoding', () => {
    const template = read('apps/web/server/api/coordinates/template.csv.get.ts')
    for (const text of [
      "csvResponse(event, 'coordinates-import-template.csv'",
      "['kind', 'id', 'latitude', 'longitude']",
      'coordinateAccess(scope)',
    ]) {
      assert.ok(template.includes(text), `template route includes ${text}`)
    }
    const geocode = read('apps/web/server/api/coordinates/geocode.post.ts')
    for (const text of [
      '/api/coordinates/geocode',
      'NUXT_GEOCODE_URL',
      'NUXT_GEOCODE_DISABLED',
      'nominatim.openstreetmap.org',
      'insideNigeria',
      'geocode_not_found',
      'geocode_outside_nigeria',
      'roundedCoordinate',
    ]) {
      assert.ok(geocode.includes(text), `geocode route includes ${text}`)
    }
    const tool = read('apps/web/components/CoordinateCompletionTool.vue')
    for (const text of [
      'geocodeItem',
      '/api/coordinates/geocode',
      '/api/coordinates/template.csv',
      'Geocode address',
      'geocodeErrors',
      'Import template',
    ]) {
      assert.ok(tool.includes(text), `coordinate tool includes ${text}`)
    }
  })
})

function existsSyncCheck(rel) {
  assert.ok(existsSync(path.join(root, rel)), `${rel} exists`)
}
