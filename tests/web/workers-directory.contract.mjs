/**
 * Workers hub / directory contract (restructure Phase 2).
 *
 * Consolidates the worker register into Office -> Workers with a Directory
 * tab (scoped people with worker_roles) and the existing Claims review tab.
 * Tests the pure directory shaping/filtering/summary and the hub/gating wiring.
 *
 * Run: node --experimental-strip-types --test tests/web/workers-directory.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { buildWorkerDirectoryRows, filterWorkerDirectoryRows, summarizeWorkerDirectory } =
  await import('../../apps/web/server/utils/worker-directory.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const exists = (rel) => existsSync(path.join(root, rel))

const branchNames = new Map([
  ['b1', 'Oke Aro'],
  ['b2', 'Ikeja'],
])
const people = [
  {
    id: 'p1',
    first_name: 'adaeze',
    last_name: 'okafor',
    preferred_name: null,
    phone: '+2348031234567',
    email: 'ada@example.com',
    branch: 'b1',
    membership_status: 'member',
    status: 'active',
    worker_roles: ['Teacher (2019)', 'Usher'],
    hq_worker_id: 4481,
    photo_file: null,
  },
  {
    id: 'p2',
    first_name: 'john',
    last_name: 'adeyemi',
    preferred_name: 'Johnny',
    phone: null,
    email: null,
    branch: 'b2',
    membership_status: 'member',
    status: 'active',
    worker_roles: ['Pastor (2010)', 'Teacher (2020)'],
    hq_worker_id: '102',
    photo_file: 'photo-file-id',
  },
  {
    id: 'p3',
    first_name: 'grace',
    last_name: 'obi',
    branch: 'b1',
    status: 'active',
    worker_roles: [],
  },
  {
    id: 'p4',
    first_name: 'moses',
    last_name: 'bello',
    branch: null,
    status: 'active',
    worker_roles: '{AVS,"Altar Worker (2020)"}',
  },
]

const rows = buildWorkerDirectoryRows(people, branchNames)

describe('worker directory model', () => {
  it('keeps only people with worker offices and strips non-worker rows', () => {
    assert.deepEqual(rows.map((row) => row.id).sort(), ['p1', 'p2', 'p4'])
  })

  it('parses office labels and appointment years without losing custom offices', () => {
    const adaeze = rows.find((row) => row.id === 'p1')
    assert.deepEqual(adaeze?.roles, [
      { label: 'Teacher (2019)', office: 'Teacher', year: 2019 },
      { label: 'Usher', office: 'Usher', year: null },
    ])
    assert.deepEqual(adaeze?.offices, ['Teacher', 'Usher'])
    assert.equal(adaeze?.has_year_gap, true)
    assert.equal(adaeze?.appointed_year, 2019)
    assert.equal(adaeze?.branch_name, 'Oke Aro')
    assert.equal(adaeze?.hq_worker_id, 4481)
    assert.equal(adaeze?.display_name, 'Okafor Adaeze')

    const moses = rows.find((row) => row.id === 'p4')
    assert.ok(moses)
    assert.deepEqual(moses.offices, ['AVS', 'Altar Worker'])
    assert.equal(moses.branch_name, null)
  })

  it('reads Postgres array literals and JSON-style labels', () => {
    const fromString = buildWorkerDirectoryRows(
      [
        {
          id: 's1',
          first_name: 'A',
          last_name: 'B',
          worker_roles: '{"Teacher (2018)","AVS"}',
        },
      ],
      new Map(),
    )
    assert.deepEqual(
      fromString[0]?.roles.map((role) => role.label),
      ['Teacher (2018)', 'AVS'],
    )
  })

  it('filters by search (name/WID/office), office and branch', () => {
    assert.deepEqual(
      filterWorkerDirectoryRows(rows, { search: '4481' }).map((row) => row.id),
      ['p1'],
    )
    assert.deepEqual(
      filterWorkerDirectoryRows(rows, { search: 'oke aro' }).map((row) => row.id),
      ['p1'],
    )
    assert.deepEqual(
      filterWorkerDirectoryRows(rows, { offices: ['teacher'] })
        .map((row) => row.id)
        .sort(),
      ['p1', 'p2'].sort(),
    )
    assert.deepEqual(
      filterWorkerDirectoryRows(rows, { branches: ['b2'] }).map((row) => row.id),
      ['p2'],
    )
  })

  it('summarises offices, branches and missing appointment years', () => {
    const summary = summarizeWorkerDirectory(rows)
    assert.equal(summary.total, rows.length)
    assert.equal(summary.without_year, 2)
    assert.deepEqual(summary.by_office[0], { office: 'Teacher', count: 2 })
    assert.ok(summary.offices.includes('Pastor'))
    assert.ok(summary.by_branch.some((entry) => entry.branch_name === 'Oke Aro'))
    assert.ok(
      summary.by_branch.some((entry) => entry.branch_name === 'Unassigned branch'),
    )
  })

  it('filters summaries against the filtered rows', () => {
    const onlyIkeja = filterWorkerDirectoryRows(rows, { branches: ['b2'] })
    const summary = summarizeWorkerDirectory(onlyIkeja)
    assert.equal(summary.total, 1)
    assert.deepEqual(summary.offices, ['Pastor', 'Teacher'])
    assert.equal(summary.without_year, 0)
  })
})

describe('Workers hub wiring', () => {
  const nav = read('apps/web/utils/navigation.ts')
  const endpoint = read('apps/web/server/api/workers/directory.get.ts')
  const page = read('apps/web/pages/workers/index.vue')
  const claims = read('apps/web/pages/workers/claims.vue')
  const tabs = read('apps/web/components/WorkersHubTabs.vue')
  const reports = read('apps/web/pages/reports/index.vue')

  it('has a Workers directory page, tab component and scoped API', () => {
    assert.ok(exists('apps/web/pages/workers/index.vue'))
    assert.ok(exists('apps/web/components/WorkersHubTabs.vue'))
    assert.ok(exists('apps/web/server/api/workers/directory.get.ts'))
    assert.match(endpoint, /requireCan\(scope, 'people', 'read'\)/)
    assert.match(endpoint, /scopeFilter\(scope\)/)
    assert.match(endpoint, /visibleFields\(scope, 'people', WORKER_DIRECTORY_FIELDS\)/)
    assert.match(endpoint, /filterWorkerDirectoryRows/)
    assert.match(endpoint, /summarizeWorkerDirectory/)
    assert.match(endpoint, /office_options/)
    assert.match(page, /data\.value\?\.office_options/)
  })

  it('points the Office Workers entry at the hub and the Claims tab stays gated', () => {
    assert.match(
      nav,
      /label: 'Workers',\s*\n\s*to: '\/workers',\s*\n\s*icon: 'i-lucide-badge-check',\s*\n\s*requires: \['people', 'read'\]/,
    )
    assert.match(tabs, /label: 'Directory', to: '\/workers'/)
    assert.match(tabs, /permissions\.can\(COLLECTIONS\.workerClaims, 'read'\)/)
    assert.match(tabs, /label: 'Claims', to: '\/workers\/claims'/)
    assert.match(claims, /<SectionHubTabs group="office" active="\/workers" \/>/)
    assert.match(claims, /<WorkersHubTabs active="claims" \/>/)
  })

  it('directory page carries search, office/branch/status filters and CSV export', () => {
    assert.match(page, /<SectionHubTabs group="office" active="\/workers" \/>/)
    assert.match(page, /<WorkersHubTabs active="directory" \/>/)
    assert.match(page, /\/api\/workers\/directory/)
    assert.match(page, /search\.value\.trim\(\)/)
    assert.match(page, /office\.value !== 'all'/)
    assert.match(page, /branch\.value !== 'all'/)
    assert.match(page, /status\.value !== 'active'/)
    assert.match(page, /downloadCsv\(/)
    assert.match(page, /Offices &amp; appointment years/)
  })

  it('points the Reports Workers family at the Workers hub', () => {
    assert.match(
      reports,
      /key: 'workers',[\s\S]*?to: '\/workers',[\s\S]*?requires: \['people', 'read'\] as const/,
    )
  })
})
