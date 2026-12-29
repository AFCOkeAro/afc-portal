import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const code = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')
describe('batch 87 — outreach filters, reports, roles and profile fields', () => {
  it('outreach list has search, branch filter, sort controls and clickable headers', () => {
    const ui = code('apps/web/pages/avs.vue')
    assert.match(ui, /searchTerm/)
    assert.match(ui, /branchFilter/)
    assert.match(ui, /toggleSort/)
    assert.match(ui, /visibleLocations/)
    assert.match(ui, /Sort by/)
  })
  it('AVS quarterly report supports zone/area scope and DOCX/PDF exports', () => {
    const ui = code('apps/web/pages/avs.vue')
    assert.match(ui, /quarterZone/)
    assert.match(ui, /quarterArea/)
    assert.match(ui, /quarterlyExportUrl/)
    assert.match(ui, /DOCX/)
    assert.match(ui, /PDF/)
    const util = code('apps/web/server/utils/avs-reports.ts')
    assert.match(util, /branch_narratives/)
    assert.match(util, /zone:/)
    assert.ok(existsSync(path.join(root, 'apps/web/server/utils/simple-documents.ts')))
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/reports/avs-quarterly-export.get.ts'),
      ),
    )
  })
  it('youth roles preserve Area Youth Head and Area Outreach Head for Telegram access', () => {
    const positions = code('apps/web/server/utils/position-modules.ts')
    assert.match(positions, /key: 'youth_head'/)
    assert.match(positions, /key: 'outreach'/)
    assert.match(positions, /area_outreach_head/)
    const youth = code('packages/shared/src/youth-trackers.ts')
    assert.match(youth, /outreach: 'Outreach Head'/)
    assert.match(
      youth,
      /area: \['youth_head', 'secretary', 'care_empowerment', 'outreach'\]/,
    )
  })
  it('usher role modules are resolved from church profile appointments', () => {
    const positions = code('apps/web/server/utils/position-modules.ts')
    assert.match(positions, /USHER_POSITION_MODULES/)
    assert.match(positions, /USHER_ROLE_CATALOG/)
    assert.match(positions, /key === 'usher'/)
    assert.match(positions, /usherModules/)
    assert.match(
      code('apps/web/server/api/admin/role-modules.get.ts'),
      /usher: 'Usher roles'/,
    )
  })
  it('person profile adds title/suffix/WECA ID, life status, spiritual history and music profile', () => {
    const migration = read(
      'services/directus/schema/migrations/20261224_0282_people_profile_avs_roles.sql',
    )
    assert.match(migration, /ADD COLUMN IF NOT EXISTS title text/)
    assert.match(migration, /ADD COLUMN IF NOT EXISTS life_status/)
    assert.match(migration, /ADD COLUMN IF NOT EXISTS music_profile/)
    assert.match(migration, /GRANT SELECT \(title/)
    const shared = code('packages/shared/src/schemas/person.ts')
    assert.match(shared, /LIFE_STATUSES/)
    assert.match(shared, /MUSIC_PROFILE_FIELDS/)
    const modal = code('apps/web/components/PeopleFormModal.vue')
    assert.match(modal, /WECA ID/)
    assert.match(modal, /Spiritual history/)
    assert.match(modal, /Music profile \(Choristers\)/)
    const profile = code('apps/web/pages/people/[id].vue')
    assert.match(profile, /setLifeStatus/)
    assert.match(profile, /musicProfile/)
    assert.match(profile, /AVS member/)
    const api = code('apps/web/server/api/people/[id].patch.ts')
    assert.match(api, /life_status_area_only/)
  })
  it('office management duplicates are hidden from the church office sidebar', () => {
    const nav = code('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Management',[\s\S]*?inSidebar: true/)
    for (const label of [
      'Transfers',
      'Tasks',
      'Minutes',
      'Leave',
      'Marriage',
      'Funerals',
    ]) {
      assert.match(nav, new RegExp(`label: '${label}',[\\s\\S]*?inSidebar: false`))
    }
  })
})
