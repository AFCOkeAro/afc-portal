/**
 * Restructure Phase 2 consolidation contracts.
 *
 * Covers the Church Profiles tab consolidation: the merged Churches surface
 * exposes All/Zones/Branches/BSC/Conference as tabs with live counts instead
 * of a dropdown while keeping the shared filters, map/list toggle and scoped
 * reads intact.
 *
 * Run: node --test tests/web/restructure-phase2.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

describe('Church Profiles tab consolidation', () => {
  const page = codeOf('apps/web/pages/churches/index.vue')

  it('renders All/Zones/Branches/BSC/Conference as tabs with icons', () => {
    assert.match(page, /const KIND_TABS = \[/)
    for (const [value, label] of [
      ['all', 'All'],
      ['zones', 'Zones'],
      ['branches', 'Branches'],
      ['bscs', 'BSC'],
      ['conference', 'Conference'],
    ]) {
      assert.match(page, new RegExp(`label: '${label}', value: '${value}'`))
    }
    assert.match(page, /aria-label="Church profile sections"/)
    assert.match(page, /v-for="tab in KIND_TABS"/)
    assert.match(page, /:aria-pressed="kind === tab\.value"/)
    assert.match(page, /@click="kind = tab\.value"/)
  })

  it('shows live per-kind counts and disables tabs the account cannot read', () => {
    assert.match(page, /function kindCount\(value: Kind\): number/)
    assert.match(page, /label="`\$\{tab\.label\} \(\$\{kindCount\(tab\.value\)\}\)`"/)
    assert.match(page, /:disabled="!kindAvailable\[tab\.value\]"/)
    assert.match(page, /zones: canZones\.value/)
    assert.match(page, /branches: canBranches\.value/)
    assert.match(page, /bscs: canBscs\.value/)
    assert.match(page, /conference: canConf\.value/)
  })

  it('replaces the kind dropdown while preserving query/deep-link handling', () => {
    assert.doesNotMatch(page, /USelectMenu[\s\S]{0,200}churches-kind/)
    assert.doesNotMatch(page, /id="churches-kind"/)
    assert.match(page, /kind\.value !== 'all' \? \{ kind: kind\.value \} : \{\}/)
    assert.match(page, /route\.query\.kind === 'zones'/)
    assert.match(page, /kind\.value = 'all'/)
  })

  it('keeps the merged search, map/list, scoped reads and warnings', () => {
    assert.match(page, /PageFilterBar/)
    assert.match(page, /Search name, code or address/)
    assert.match(page, /missingGeo/)
    assert.match(page, /kindWarnings/)
    assert.match(page, /\/api\/branches/)
    assert.match(page, /\/api\/zones/)
    assert.match(page, /\/api\/bscs/)
    assert.match(page, /\/api\/conference-centres/)
    assert.match(page, /<SectionHubTabs group="office" active="\/churches" \/>/)
  })
})
