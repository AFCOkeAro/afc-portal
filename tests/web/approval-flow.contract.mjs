/**
 * Restructure Phase 3 contract — central Approval Flow inbox.
 *
 * The hub aggregates the approval queues already owned by each module and
 * calls their existing decision routes; only the event-resources aggregation
 * route is new and reuses the event_resources update grant with event scope.
 *
 * Run: node --test tests/web/approval-flow.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const exists = (rel) => existsSync(path.join(root, rel))
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

const CATALOG = codeOf('packages/shared/src/approval-flow.ts')
const ROUTE = codeOf('apps/web/server/api/approvals/resources.get.ts')
const PAGE = codeOf('apps/web/pages/admin/approvals.vue')
const ROW = codeOf('apps/web/components/ApprovalFlowItemRow.vue')
const NAV = codeOf('apps/web/utils/navigation.ts')

describe('Approval Flow catalogue', () => {
  it('defines the nine module-owned approval chains', () => {
    for (const key of [
      'leave',
      'transfer',
      'worker_claim',
      'funeral',
      'marriage',
      'event_resource',
      'invite',
      'youth_purse',
      'department_purse',
    ]) {
      assert.match(CATALOG, new RegExp(`key: '${key}'`))
    }
    assert.match(CATALOG, /export const APPROVAL_CHAINS/)
    assert.match(CATALOG, /export interface ApprovalFlowItem/)
    assert.match(CATALOG, /approvalChainFor/)
    assert.match(CATALOG, /approvalStatusLabel/)
    assert.match(CATALOG, /Module-owned decisions|sourceRoute/)
  })
})

describe('Approval Flow inbox', () => {
  it('ships as an Admin page with a deep-link alias and sidebar entry', () => {
    assert.ok(exists('apps/web/pages/admin/approvals.vue'))
    assert.ok(exists('apps/web/components/ApprovalFlowItemRow.vue'))
    assert.ok(exists('apps/web/pages/approval-flow.vue'))
    assert.match(
      NAV,
      /label: 'Approval Flow',\s*\n\s*to: '\/admin\/approvals',[\s\S]*?group: 'admin'/,
    )
    assert.match(PAGE, /<SectionHubTabs group="admin" active="\/admin\/approvals" \/>/)
    const alias = codeOf('apps/web/pages/approval-flow.vue')
    assert.match(alias, /path: '\/admin\/approvals'/)
    assert.match(alias, /redirectCode: 301/)
  })

  it('has the four approved tabs with scoped counts and filters', () => {
    for (const key of ['my', 'all', 'chains', 'audit']) {
      assert.match(PAGE, new RegExp(`id: '${key}'`))
    }
    for (const label of [
      'My approvals',
      'All requests',
      'Approval chains',
      'Approval audit',
    ]) {
      assert.match(PAGE, new RegExp(`label: '${label}'`))
    }
    assert.match(PAGE, /const myApprovals = computed/)
    assert.match(PAGE, /const allFiltered = computed/)
    assert.match(PAGE, /const auditRows = computed/)
    assert.match(PAGE, /v-model="allSearch"/)
    assert.match(PAGE, /v-model="allModule"/)
    assert.match(PAGE, /v-model="allState"/)
    assert.match(PAGE, /v-model="auditModule"/)
    assert.match(PAGE, /Approval Flow sections/)
  })

  it('loads every queue through the existing module APIs and gates on capabilities', () => {
    assert.match(PAGE, /permissions\.can\(COLLECTIONS\.leaveRequests, 'read'\)/)
    assert.match(PAGE, /permissions\.can\(COLLECTIONS\.transfers, 'read'\)/)
    assert.match(PAGE, /permissions\.can\(COLLECTIONS\.workerClaims, 'read'\)/)
    assert.match(PAGE, /permissions\.can\(COLLECTIONS\.funeralCases, 'read'\)/)
    assert.match(PAGE, /permissions\.can\(COLLECTIONS\.marriageCases, 'read'\)/)
    assert.match(PAGE, /permissions\.can\(COLLECTIONS\.eventResources, 'update'\)/)
    assert.match(PAGE, /permissions\.can\(COLLECTIONS\.eventInvites, 'read'\)/)
    assert.match(PAGE, /permissions\.can\(COLLECTIONS\.youthProfiles, 'read'\)/)
    assert.match(PAGE, /permissions\.can\(COLLECTIONS\.departments, 'read'\)/)
    for (const url of [
      '/api/leave-requests',
      '/api/transfers',
      '/api/workers/claims',
      '/api/funerals',
      '/api/marriage-cases',
      '/api/approvals/resources',
      '/api/invites',
      '/api/youth/purse/accounts',
      '/api/department-purse/accounts',
    ]) {
      assert.match(PAGE, new RegExp(url.replaceAll('/', '\\/')))
    }
    assert.match(PAGE, /loadPurseModule\('youth_purse'\)/)
    assert.match(PAGE, /loadPurseModule\('department_purse'\)/)
  })

  it('uses existing decision routes and leaves complex reviews on their source page', () => {
    assert.match(PAGE, /api\.patch\(`\/api\/leave-requests\/\$\{item\.sourceId\}`/)
    assert.match(PAGE, /api\.patch\(`\/api\/transfers\/\$\{item\.sourceId\}`/)
    assert.match(
      PAGE,
      /api\.post\(`\/api\/workers\/claims\/\$\{item\.sourceId\}\/approve`/,
    )
    assert.match(PAGE, /api\.post\(`\/api\/funerals\/\$\{item\.sourceId\}\/approve`/)
    assert.match(PAGE, /api\.patch\(`\/api\/events\/resources\/\$\{item\.sourceId\}`/)
    assert.match(PAGE, /api\.post\(`\/api\/invites\/\$\{item\.sourceId\}\/approve`/)
    assert.match(
      PAGE,
      /api\.patch\(`\/api\/youth\/purse\/transactions\/\$\{item\.sourceId\}`/,
    )
    assert.match(
      PAGE,
      /api\.patch\(`\/api\/department-purse\/transactions\/\$\{item\.sourceId\}`/,
    )
    assert.match(
      PAGE,
      /api\.post\(`\/api\/workers\/claims\/\$\{target\.sourceId\}\/reject`/,
    )
    assert.match(PAGE, /inlineActions: false/)
    assert.match(PAGE, /Reject worker claim/)
    assert.match(ROW, /item\.canDisburse/)
    assert.match(ROW, /item\.pending && item\.canApprove/)
    assert.match(ROW, /item\.pending && item\.canReject/)
    assert.match(ROW, /approvalStatusLabel\(item\.status\)/)
  })
})

describe('Approval Flow event-resource aggregation route', () => {
  it('requires event_resources update and keeps event/branch scope fail-closed', () => {
    assert.match(ROUTE, /requireCan\(scope, 'event_resources', 'update'\)/)
    assert.match(ROUTE, /eventScopeFilter\(scope\)/)
    assert.match(ROUTE, /canAccessPrivateEvent\(scope\.role, row\)/)
    assert.match(ROUTE, /scopeFilter\(scope\)/)
    assert.match(ROUTE, /status === 'all' \? undefined : \{ status: \{ _eq: status \} \}/)
    assert.match(ROUTE, /throwStoreUnavailable\(error, 'resource_store', '0054'\)/)
  })

  it('exposes the funeral programme approval timestamp for the audit tab', () => {
    assert.match(
      codeOf('apps/web/server/api/funerals/index.get.ts'),
      /'programme_approved_by',\s*\n\s*'programme_approved_at'/,
    )
  })
})
