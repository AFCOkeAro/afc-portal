/**
 * Restructure Phase 3 contract — Youth Campus Fellowship gaps.
 *
 * Covers mentor/POC pairing on campus students and youth candidates, plus
 * the consolidated Campus Fellowship workspace linking Campus Forum,
 * coaching, admissions/AFCF and graduation/AFCMF handshakes.
 *
 * Run: node --test tests/web/youth-campus-fellowship.contract.mjs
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

describe('Phase 3 mentor/POC pairing foundation', () => {
  it('ships migration 0267 with guarded rollback and DB suite 198', () => {
    const mig =
      'services/directus/schema/migrations/20261223_0267_youth_mentor_poc_pairing.sql'
    const down =
      'services/directus/schema/migrations/rollback/20261223_0267_youth_mentor_poc_pairing.down.sql'
    assert.ok(exists(mig))
    assert.ok(exists(down))
    assert.ok(exists('tests/db/198_youth_mentor_poc_pairing.sql'))
    const sql = codeOf(mig)
    assert.match(
      sql,
      /ALTER TABLE campus_students[\s\S]*?mentor_person uuid REFERENCES people/,
    )
    assert.match(sql, /ADD COLUMN IF NOT EXISTS poc_person uuid REFERENCES people/)
    assert.match(
      sql,
      /ALTER TABLE youth_profiles[\s\S]*?mentor_person uuid REFERENCES people/,
    )
    assert.match(sql, /GRANT SELECT \(mentor_person, poc_person\)/)
    assert.match(sql, /directus_fields/)
    const rollback = codeOf(down)
    assert.match(rollback, /refusing to roll back mentor\/POC pairing/)
    assert.match(rollback, /DROP COLUMN IF EXISTS mentor_person/)
  })

  it('validates pairings against scoped people and enriches names', () => {
    const util = codeOf('apps/web/server/utils/campus.ts')
    assert.match(util, /'mentor_person'/)
    assert.match(util, /'poc_person'/)
    assert.match(util, /export async function assertPairingPerson/)
    assert.match(util, /Choose a person in your scope for that pairing/)

    const post = codeOf('apps/web/server/api/campus/students/index.post.ts')
    assert.match(post, /mentor_person: z\.string\(\)\.uuid\(\)\.nullish\(\)/)
    assert.match(post, /await assertPairingPerson\(event, scope, form\.mentor_person/)
    assert.match(post, /mentor_person: form\.mentor_person \?\? null/)

    const patch = codeOf('apps/web/server/api/campus/students/[id].patch.ts')
    assert.match(patch, /await assertPairingPerson\(event, scope, form\.poc_person/)
    assert.match(patch, /'mentor_person',\s*\n\s*'poc_person'/)

    const list = codeOf('apps/web/server/api/campus/students/index.get.ts')
    assert.match(list, /row\.mentor_person/)
    assert.match(list, /mentor_name: nameOf\(row\.mentor_person\)/)
    assert.match(list, /poc_name: nameOf\(row\.poc_person\)/)

    const detail = codeOf('apps/web/server/api/campus/students/[id].get.ts')
    assert.match(detail, /mentor_name: nameOf\(row\.mentor_person\)/)
    assert.match(detail, /poc_name: nameOf\(row\.poc_person\)/)
  })

  it('lets campus student records and youth candidate profiles store pairings', () => {
    const campusSchema = codeOf('packages/shared/src/schemas/campus.ts')
    assert.match(campusSchema, /mentor_person: z\.string\(\)\.uuid\(\)\.nullish\(\)/)
    assert.match(campusSchema, /poc_person: z\.string\(\)\.uuid\(\)\.nullish\(\)/)

    const youthSchema = codeOf('packages/shared/src/schemas/youth.ts')
    assert.match(youthSchema, /mentor_person: string \| null/)
    assert.match(youthSchema, /mentor_person: z\.string\(\)\.uuid\(\)\.nullish\(\)/)

    const youthPost = codeOf('apps/web/server/api/youth/index.post.ts')
    assert.match(
      youthPost,
      /await assertPairingPerson\(event, scope, form\.mentor_person/,
    )
    assert.match(youthPost, /poc_person: form\.poc_person \?\? null/)

    const youthPatch = codeOf('apps/web/server/api/youth/[id].patch.ts')
    assert.match(youthPatch, /await assertPairingPerson\(event, scope, form\.poc_person/)

    const youthGet = codeOf('apps/web/server/api/youth/[id].get.ts')
    assert.match(youthGet, /mentor_name:/)
    assert.match(youthGet, /poc_name:/)
    assert.match(youthGet, /'mentor_person',\s*\n\s*'poc_person'/)
  })

  it('exposes pairing pickers on the campus-care detail and youth profile editor', () => {
    const campusPage = codeOf('apps/web/pages/campus/students/[id].vue')
    assert.match(campusPage, /mentor_person: ''/)
    assert.match(campusPage, /poc_person: ''/)
    assert.match(campusPage, /aria-label="Mentor pairing"/)
    assert.match(campusPage, /aria-label="POC pairing"/)
    assert.match(campusPage, /body\.mentor_person = form\.mentor_person \|\| null/)
    assert.match(campusPage, /body\.poc_person = form\.poc_person \|\| null/)
    assert.match(campusPage, /row\.mentor_name/)
    assert.match(campusPage, /row\.poc_name/)

    const modal = codeOf('apps/web/components/YouthProfileFormModal.vue')
    assert.match(modal, /mentor_person: existing\?\.mentor_person \?\? ''/)
    assert.match(modal, /mentor_person: form\.mentor_person \|\| null/)
    assert.match(modal, /label="Mentor \(paired\)"/)
    assert.match(modal, /label="POC \(paired\)"/)

    const youthPage = codeOf('apps/web/pages/youth/[id].vue')
    assert.match(youthPage, /profile\.mentor_name/)
    assert.match(youthPage, /profile\.poc_name/)
  })
})

describe('Phase 3 Campus Fellowship workspace', () => {
  const page = codeOf('apps/web/pages/youth/campus-fellowship.vue')
  const nav = codeOf('apps/web/utils/navigation.ts')
  const hub = codeOf('apps/web/components/YouthHubTabs.vue')

  it('ships a Campus Fellowship tab workspace with handshakes, pairing, Forum and coaching', () => {
    assert.ok(exists('apps/web/pages/youth/campus-fellowship.vue'))
    assert.match(page, /title="Campus Fellowship"/)
    assert.match(page, /<YouthHubTabs \/>/)
    assert.match(page, /AFCF admission handshakes/)
    assert.match(page, /AFCMF graduation handshakes/)
    assert.match(page, /Two distinct handshakes/)
    assert.match(page, /Admission handshake — AFCF/)
    assert.match(page, /Graduation handshake — AFCMF/)
    assert.match(page, /Mentor &amp; POC pairing/)
    assert.match(page, /\/api\/campus\/students/)
    assert.match(page, /\/api\/campus\/programmes/)
    assert.match(page, /\/api\/youth\/campus-forum/)
    assert.match(page, /\/api\/campus\/support/)
    assert.match(page, /useColumnVisibility\(/)
    assert.match(page, /ColumnVisibilityMenu/)
    assert.match(page, /Export CSV/)
    assert.match(page, /to: '\/youth\/trackers\/coaching'/)
    assert.match(page, /to: '\/youth\/trackers\/undergraduate'/)
    assert.match(page, /to: '\/youth\/trackers\/graduates'/)
    assert.match(page, /to: '\/youth\/trackers\/pocs'/)
    assert.match(page, /to: '\/youth\/trackers\/checklists'/)
  })

  it('adds Campus Fellowship to youth navigation and hub tabs and links Campus Forum', () => {
    assert.match(
      nav,
      /label: 'Campus Fellowship',\s*\n\s*to: '\/youth\/campus-fellowship',[\s\S]*?group: 'youth'/,
    )
    assert.match(
      hub,
      /\{ label: 'Campus Fellowship', to: '\/youth\/campus-fellowship', requires: YOUTH \}/,
    )
    assert.match(hub, /path\.startsWith\('\/youth\/campus-fellowship'\)/)
    assert.match(
      codeOf('apps/web/pages/youth/campus-forum.vue'),
      /to="\/youth\/campus-fellowship"/,
    )
  })
})
