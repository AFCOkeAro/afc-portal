import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 128 — area-wide wedding lookup and AVS secretary search', () => {
  it('resolves branch area via zone fallback and uses an admin lookup token for area members', () => {
    const helper = read('apps/web/server/utils/branch-area.ts')
    assert.match(helper, /branchAreaIdFromRow/)
    assert.match(helper, /\/items\/zones\/\$\{encodeURIComponent\(zoneId\)\}/)
    assert.match(helper, /resolveBranchAreaId/)
    assert.match(helper, /listAreaBranchIds/)
    assert.match(helper, /filter: \{ area: \{ _eq: areaId \} \}/)
    const catalogues = read('apps/web/server/api/attendance/sheets/catalogues.get.ts')
    assert.match(catalogues, /directusAdminToken/)
    assert.match(catalogues, /const lookupToken = await directusAdminToken/)
    assert.match(catalogues, /loadAreaMembers\(event, lookupToken, areaId, members\)/)
    const put = read('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /resolveBranchAreaId/)
    assert.match(put, /listAreaBranchIds/)
    assert.match(put, /areaLookupToken = await directusAdminToken/)
    const patch = read('apps/web/server/api/reports/programmes/[id].patch.ts')
    assert.match(patch, /resolveBranchAreaId/)
    assert.match(patch, /listAreaBranchIds/)
  })

  it('provides a limited public secretary search for AVS/Teachers/Ministers/Pastors and shows it as typeahead', () => {
    const endpointPath = 'apps/web/server/api/public/avs-secretary-search.get.ts'
    assert.ok(existsSync(path.join(root, endpointPath)))
    const endpoint = read(endpointPath)
    assert.match(endpoint, /if \(q\.length < 2\) return \{ data: \[\] \}/)
    assert.match(endpoint, /teacher\|minister\|pastor\|avs\|secretary/i)
    assert.match(endpoint, /outreach_location_secretaries/)
    assert.match(endpoint, /pastorIds/)
    assert.match(endpoint, /\.slice\(0, 8\)/)
    assert.match(endpoint, /maxRequests: 120/)
    assert.doesNotMatch(endpoint, /phone|email/)
    const page = read('apps/web/pages/avs-weekly-report.vue')
    assert.match(page, /\/api\/public\/avs-secretary-search\?q=/)
    assert.match(page, /secretarySuggestions/)
    assert.match(page, /No matching secretary, teacher, minister or pastor/)
    assert.doesNotMatch(page, /<USelect[^>]*secretary/i)
    const avs = read('apps/web/pages/avs.vue')
    assert.match(avs, /to="\/avs-weekly-report"/)
    assert.match(avs, /label="Record weekly report"/)
    const outreach = read('apps/web/pages/outreach/dashboard.vue')
    assert.match(outreach, /to="\/avs-weekly-report"/)
    assert.match(outreach, /label="Record weekly report"/)
  })
})
