/**
 * AFC-1476 Dec 2026 batch 142 contract:
 * - Ministry positional roles (pastors and secretaries) can open the Reports
 *   module and download reports according to their scoped grants.
 * - The annual DOCX quarterly report at the end is formatted as headings and
 *   narrative paragraphs/lines instead of a single bullet per branch.
 *
 * Run: node --test tests/web/dec2026-batch142-ministry-reports-quarterly.contract.mjs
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
    .replace(/\/\/.*\n?/g, '')

describe('ministry report module for pastors and secretaries', () => {
  const positions = codeOf('apps/web/server/utils/position-modules.ts')
  const migration = read(
    'services/directus/schema/migrations/20261231_0304_ministry_report_modules.sql',
  )
  const rollback = read(
    'services/directus/schema/migrations/rollback/20261231_0304_ministry_report_modules.down.sql',
  )

  it('widens position module scope checks for ministry roles', () => {
    assert.match(migration, /position_module_access_scope_kind_check/)
    assert.match(migration, /position_module_roles_scope_kind_check/)
    assert.match(migration, /'usher','ministry'/)
    assert.match(
      rollback,
      /DELETE FROM position_module_access WHERE scope_kind = 'ministry'/,
    )
  })

  it('defines a Reports module with scoped download data grants', () => {
    assert.match(positions, /MINISTRY_POSITION_MODULES/)
    assert.match(positions, /ministryModule\(\s*'reports'/)
    assert.match(positions, /g\('attendance_sessions', 'read'\)/)
    assert.match(positions, /g\('attendance_sheets', 'read'\)/)
    assert.match(positions, /g\('attendance_counts', 'read'\)/)
    assert.match(positions, /g\('branches', 'read'\)/)
    assert.match(positions, /MINISTRY_ROLE_CATALOG/)
    for (const role of [
      'branch_pastor',
      'zone_pastor',
      'area_overseer',
      'branch_secretary',
      'zone_secretary',
      'area_secretary',
    ]) {
      assert.match(positions, new RegExp(`key: '${role}'`))
    }
    assert.match(positions, /ministry: Object\.fromEntries/)
    assert.match(
      positions,
      /MINISTRY_ROLE_CATALOG\.map\(\(role\) => \[role\.key, \['reports'\]\]\)/,
    )
  })

  it('resolves leadership pointers and secretary appointments to ministry roles', () => {
    assert.match(positions, /pastorBranchesRes/)
    assert.match(positions, /pastorZonesRes/)
    assert.match(positions, /filter: \{ pastor: \{ _eq: person \} \}/)
    assert.match(positions, /filter: \{ leader: \{ _eq: person \} \}/)
    assert.match(positions, /ministryRoleSet\.add\('branch_pastor'\)/)
    assert.match(positions, /ministryRoleSet\.add\('zone_pastor'\)/)
    assert.match(positions, /ministryRoleSet\.add\('area_overseer'\)/)
    assert.match(positions, /ministryRoleSet\.add\('branch_secretary'\)/)
    assert.match(positions, /collectGrants\(MINISTRY_POSITION_MODULES, ministryModules\)/)
  })

  it('exposes Pastor & Secretary roles in Admin role modules', () => {
    const api = codeOf('apps/web/server/api/admin/role-modules.get.ts')
    const page = codeOf('apps/web/pages/admin/role-modules.vue')
    assert.match(api, /ministry: 'Pastor & Secretary roles'/)
    assert.match(api, /'ministry'/)
    assert.match(page, /\| 'ministry'/)
    assert.match(page, /Ministry roles come from live church leadership/)
    assert.match(page, /activeScope\.kind\)/)
    assert.match(
      codeOf('apps/web/server/api/admin/role-modules.put.ts'),
      /POSITION_SCOPE_KINDS/,
    )
  })

  it('adds report data collections to the branch secretary role profile', () => {
    const profiles = read('packages/shared/src/role-profiles.ts')
    for (const collection of [
      "'attendance_records'",
      "'blessings'",
      "'visitors'",
      "'zones'",
      "'areas'",
    ]) {
      assert.ok(profiles.includes(collection), collection)
    }
  })
})

describe('quarterly report formatting in annual DOCX', () => {
  const doc = codeOf('apps/web/server/api/reports/annual-export.get.ts')

  it('renders quarterly reports at the end as headings and lines/paragraphs', () => {
    assert.match(doc, /heading: 'Quarterly Report'/)
    assert.match(
      doc,
      /heading: `Quarterly Report — \$\{row\.branchName\} — \$\{row\.quarter\}`/,
    )
    assert.match(doc, /projectFieldEntries/)
    assert.match(doc, /paragraphs\.push\(`\$\{field\.label\}: \$\{lines\[0\]\}`\)/)
    assert.match(doc, /for \(const line of lines\.slice\(1\)\) paragraphs\.push\(line\)/)
    assert.doesNotMatch(doc, /const projectBullets/)
    assert.doesNotMatch(doc, /Branch projects, infrastructure and quarterly highlights/)
  })
})
