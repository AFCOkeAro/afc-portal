/**
 * AFC-1476 Dec 2026 batch 20 contract:
 * - Groups are branch-based (Groups 1-4 belong to Oke Aro Branch); departments
 *   span area/zone/branch and leadership coverage never leaks a branch group
 *   to another branch through the area denormalisation.
 * - Branch pastor pointers are backfilled from the branch phone directory and
 *   branch details are editable from the zone/area profile.
 * - Newcomers count imported session visitor headcounts as well as the
 *   visitors register and attendance counts; report/compare windows apply to
 *   every dated section (blessings, finance, events, outreach, newcomers).
 * - Profile overview counts FFC, semi-formed and worship centres correctly and
 *   shows per-branch breakdowns with total rows for workers, blessings,
 *   outreach, events and tithe/offering.
 * - Branch, zone and area profiles are available inside the Telegram mini app
 *   with switch-profile, report-year and compare controls.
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

describe('Branch-based groups and branch/zone/area departments', () => {
  it('moves Groups 1-4 to Oke Aro Branch and backfills branch pastors', () => {
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261221_0243_groups_branch_pastors.sql',
        ),
      ),
    )
    const migration = codeOf(
      'services/directus/schema/migrations/20261221_0243_groups_branch_pastors.sql',
    )
    assert.match(migration, /branch = b\.id/)
    assert.match(migration, /b\.code = 'OKE-ARO'/)
    assert.match(migration, /LAG-NORTH-GROUP-1/)
    assert.match(migration, /LAG-NORTH-GROUP-4/)
    assert.match(migration, /people_departments/)
    assert.match(migration, /worker_roles::text ILIKE '%Pastor%'/)
    assert.match(migration, /HAVING count\(DISTINCT p\.id\) = 1/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0243_groups_branch_pastors.down.sql',
        ),
      ),
    )
  })

  it('requires a branch for groups in the API and UI, while ministries span levels', () => {
    const create = codeOf('apps/web/server/api/departments/index.post.ts')
    assert.match(create, /group_branch_required/)
    assert.match(create, /Groups are branch-based/)
    const patch = codeOf('apps/web/server/api/departments/[id].patch.ts')
    assert.match(patch, /resultingType === 'group' && !nextBranch/)
    assert.match(patch, /department_type/)
    const index = codeOf('apps/web/pages/departments/index.vue')
    assert.match(index, /kind === 'group' && groupBranch\.value === ''/)
    assert.match(index, /Groups are branch-based/)
    assert.match(index, /createKind === 'ministry' && groupBranch === ''/)
    const detail = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(detail, /editDeptForm\.value\.department_type === 'group'/)
    assert.match(detail, /Groups are branch-based/)
  })

  it('resolves leadership coverage by most-specific placement', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /if \(dBranch !== null\) return dBranch === unitBranchId/)
    assert.match(profile, /if \(dBranch !== null\) return branchIds\.includes\(dBranch\)/)
    assert.match(profile, /const coversUnit/)
  })
})

describe('Profile newcomers, compare windows, counts and breakdowns', () => {
  it('counts imported session visitor headcounts and compares newcomers', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /headcount_visitors\?: number \| null/)
    assert.match(profile, /sessionVisitorHeadcountByBranch/)
    assert.match(profile, /compareSessionVisitorHeadcountByBranch/)
    assert.match(profile, /compareNewcomers/)
    assert.match(profile, /compareNewcomersByBranch/)
  })

  it('applies compare/report windows across blessings, finance, events and outreach', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /const fetchTo =/)
    assert.match(profile, /service_date: \{ _gte: fetchFrom, _lte: fetchTo \}/)
    assert.match(profile, /compareBlessingsTotal/)
    assert.match(profile, /compareIncomeTotal/)
    assert.match(
      profile,
      /eventsSection\.compareCount = compareWindow \? compareEventCount : null/,
    )
    assert.match(profile, /compareOutreachCount/)
    assert.match(profile, /compareNewcomersByBranch/)
  })

  it('counts actual branch types and labels', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /export function branchTypeLabel/)
    assert.match(profile, /FFC \(Full-fledged\)/)
    assert.match(profile, /Semi-formed/)
    assert.match(profile, /t === 'afwc' \|\| t === 'worship_centre'/)
    assert.match(profile, /t === 'full_fledged' \|\| t === 'branch' \|\| t === 'main'/)
    assert.match(profile, /t === 'semi_formed' \|\| t === 'preaching_station'/)
  })

  it('adds per-branch breakdowns for workers, outreach, events and finance', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /export interface ProfileOutreachBranch/)
    assert.match(profile, /export interface ProfileFinanceBranch/)
    assert.match(profile, /export interface ProfileEventBranch/)
    assert.match(profile, /pastors: number/)
    assert.match(profile, /outreach\.perBranch/)
    assert.match(profile, /finance\.perBranch/)
    assert.match(profile, /eventsSection\.perBranch/)
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /Workers by branch/)
    assert.match(view, /Outreach by branch/)
    assert.match(view, /Events by branch/)
    assert.match(view, /Tithe &amp; offering by branch/)
    assert.match(view, /profile.workers.perBranch.length > 0/)
    assert.match(view, /profile.blessings.perBranch.length > 0/)
    assert.match(view, /data-testid="outreach-by-branch"/)
    assert.match(view, /data-testid="events-by-branch"/)
    assert.match(view, /data-testid="finance-by-branch"/)
    assert.match(view, /workerBranchTotals/)
    assert.match(view, /blessingBranchTotals/)
    assert.match(view, /outreachBranchTotals/)
    assert.match(view, /eventBranchTotals/)
    assert.match(view, /financeBranchTotals/)
    assert.match(view, /FFC \(full-fledged\)/)
    assert.match(view, /Semi-formed churches/)
    assert.match(view, /Worship centres \(AFWC\)/)
  })
})

describe('Branch detail edits from the profile', () => {
  it('offers an Edit button on branch details like conference centres', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /canEditBranches/)
    assert.match(view, /openBranchEdit\(row\)/)
    assert.match(view, /saveBranchEdit/)
    assert.match(view, /api\.patch\(`\/api\/branches\/\$\{branch\.id\}`/)
    assert.match(view, /Edit \$\{branchEditTarget\?\.name/)
    assert.match(view, /Branch pastor/)
    assert.match(view, /Branch type/)
    const matrix = read('packages/shared/src/role-matrix.ts')
    assert.match(matrix, /zone_admin: \[CRU, 'own_zone'\]/)
    const schema = read('packages/shared/src/schemas/leadership.ts')
    assert.match(schema, /branch_type: z/)
    assert.match(schema, /year_founded: z\.number/)
    const patch = codeOf('apps/web/server/api/branches/[id].patch.ts')
    assert.match(patch, /if \(form\.branch_type !== undefined\) patch\.branch_type/)
    assert.match(patch, /if \(form\.year_founded !== undefined\) patch\.year_founded/)
  })

  it('resolves reminder branch contacts only from an unambiguous same-branch phone match', () => {
    const notify = codeOf('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /matches\.length === 1/)
    assert.match(notify, /String\(row\.branch \?\? ''\) === branchId/)
    assert.match(notify, /fields: 'id,phone,branch'/)
  })
})

describe('Telegram branch / zone / area profile', () => {
  it('exposes profile units and a scoped profile endpoint', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /export interface MiniProfileUnit/)
    assert.match(access, /profileUnit: MiniProfileUnit \| null/)
    assert.match(access, /profileUnits: MiniProfileUnit\[\]/)
    assert.match(
      access,
      /const canViewProfile =\s*\n?\s*canSection\(scope, 'profile'\) && Boolean\(profileUnit/,
    )
    assert.match(access, /scopeKind === 'area'/)
    assert.match(access, /scopeKind === 'zone'/)
    assert.match(access, /scopeKind === 'branch'/)
    const endpoint = codeOf('apps/web/server/api/telegram/mini/profile.get.ts')
    assert.match(endpoint, /verifyTelegramMiniRequest\(event\)/)
    assert.match(endpoint, /resolveTelegramMiniAccess\(event, chatId\)/)
    assert.match(endpoint, /if \(!access\.canViewProfile \|\| !access\.profileUnit\)/)
    assert.match(endpoint, /profile_out_of_scope/)
    assert.match(endpoint, /buildHierarchyProfile/)
    assert.match(endpoint, /compare_year/)
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /key: 'profile'/)
    assert.match(sections, /canViewProfile/)
    const bootstrap = codeOf('apps/web/server/api/telegram/mini.get.ts')
    assert.match(bootstrap, /canViewProfile: miniAccess\?\.canViewProfile/)
    assert.match(
      bootstrap,
      /profileUnits: miniAccess\?\.canViewProfile \? \(miniAccess\.profileUnits/,
    )
  })

  it('renders the Telegram profile with switch-profile, report-year and compare controls', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /activeTab === 'profile'/)
    assert.match(page, /Switch profile/)
    assert.match(page, /Report year/)
    assert.match(page, /Compare with/)
    assert.match(page, /\/api\/telegram\/mini\/profile/)
    assert.match(page, /Workers by branch/)
    assert.match(page, /Blessings breakdown/)
    assert.match(page, /Outreach by branch/)
    assert.match(page, /Events by branch/)
    assert.match(page, /Tithe &amp; offering by branch/)
    assert.match(page, /profileWorkerTotals/)
    assert.match(page, /profileBlessingTotals/)
    assert.match(page, /profileFinanceTotals/)
  })
})
