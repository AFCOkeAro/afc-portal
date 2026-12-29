/**
 * Batch 78 contract — campus student profiles, campus directory matching,
 * checklist editing/ordering, undergraduate dashboard counts and navigation.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')
const sqlOf = (rel) =>
  codeOf(rel)
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')

const MIGRATION_273 =
  'services/directus/schema/migrations/20261223_0273_campus_campuses_and_match.sql'
const DOWN_273 =
  'services/directus/schema/migrations/rollback/20261223_0273_campus_campuses_and_match.down.sql'
const MIGRATION_274 =
  'services/directus/schema/migrations/20261223_0274_checklist_default_template.sql'
const DOWN_274 =
  'services/directus/schema/migrations/rollback/20261223_0274_checklist_default_template.down.sql'

describe('batch 78 — campus campuses + matching tables (0273)', () => {
  it('creates the campus reference table with seeded campuses and rollback', () => {
    assert.ok(existsSync(path.join(root, MIGRATION_273)))
    assert.ok(existsSync(path.join(root, DOWN_273)))
    const src = sqlOf(MIGRATION_273)
    assert.match(src, /CREATE TABLE IF NOT EXISTS campus_campuses/)
    assert.match(src, /LUTH Idi-Araba Campus/)
    assert.match(src, /Epe Campus/)
    assert.match(src, /campus_match_status/)
    assert.match(src, /CREATE TABLE IF NOT EXISTS campus_match_reports/)
    assert.match(src, /UNIQUE \(raw_institution\)/)
    assert.match(sqlOf(DOWN_273), /refusing to roll back campus matching/)
  })

  it('shared helpers compute year on campus and match statuses', () => {
    const shared = codeOf('packages/shared/src/youth-trackers.ts')
    assert.match(shared, /computeYearOnCampus/)
    assert.match(shared, /CAMPUS_INSTITUTION_MATCH_STATUSES/)
    assert.match(shared, /nowYear - year \+ 1/)
  })

  it('campus student APIs accept campus, institution and match fields', () => {
    const fields = codeOf('apps/web/server/utils/campus.ts')
    for (const field of ['campus', 'campus_match_status', 'campus_match_note']) {
      assert.match(fields, new RegExp(field))
    }
    const patch = codeOf('apps/web/server/api/campus/students/[id].patch.ts')
    assert.match(patch, /institution: z\.string\(\)\.uuid\(\)/)
    assert.match(patch, /campus: z\.string\(\)/)
    assert.match(patch, /campus_match_status/)
    assert.match(patch, /'institution'/)
    assert.match(codeOf('apps/web/server/api/campus/students/index.post.ts'), /campus_match_status/)
  })

  it('matching APIs group raw institution values and apply matches/call reports', () => {
    for (const route of [
      'apps/web/server/api/campus/institutions.get.ts',
      'apps/web/server/api/campus/institution-matching.get.ts',
      'apps/web/server/api/campus/institution-matching.post.ts',
      'apps/web/server/utils/campus-institutions.ts',
    ]) {
      assert.ok(existsSync(path.join(root, route)), route)
    }
    const get = codeOf('apps/web/server/api/campus/institution-matching.get.ts')
    assert.match(get, /people\.institution|institution: string \| null/)
    assert.match(get, /raw_institution/)
    assert.match(get, /campus_match_reports/)
    assert.match(get, /matched_count/)
    const post = codeOf('apps/web/server/api/campus/institution-matching.post.ts')
    assert.match(post, /needs_call/)
    assert.match(post, /campus_match_status/)
    assert.match(post, /matched_students/)
  })
})

describe('batch 78 — undergraduate tracker table, actions and top counts', () => {
  const page = codeOf('apps/web/pages/youth/trackers/undergraduate.vue')

  it('shows admission year, year on campus and campus columns', () => {
    assert.match(page, /year_on_campus/)
    assert.match(page, /key: 'campus'/)
    assert.match(page, /key: 'year_on_campus'/)
    assert.match(page, /Year on campus/)
  })

  it('shows dashboard-top admission year, level, year-on-campus and campus matching counts', () => {
    assert.match(page, /By admission year/)
    assert.match(page, /By level/)
    assert.match(page, /Year on campus/)
    assert.match(page, /Campus matching/)
    assert.match(page, /admissionYearCounts/)
    assert.match(page, /levelCounts/)
    assert.match(page, /campusMatchCounts/)
  })

  it('removes Check in today and per-row AFCF, uses tooltip icon actions', () => {
    assert.doesNotMatch(page, /Check in today/)
    assert.doesNotMatch(page, /checkInToday/)
    assert.doesNotMatch(page, /label="AFCF"/)
    assert.match(page, /AFCF_JAMBITES_URL/)
    assert.match(page, /<UTooltip text="Edit undergraduate record">/)
    assert.match(page, /<UTooltip text="Open campus care record">/)
    assert.match(page, /<UTooltip text="Open person profile">/)
    assert.match(page, /i-lucide-user/)
  })

  it('campus check-in is driven by the call/chat contact log', () => {
    const post = codeOf('apps/web/server/api/campus/students/[id]/contacts.post.ts')
    assert.match(post, /checkin_date: contactDate/)
    assert.match(post, /summary_note/)
    assert.match(page, /Log call\/chat/)
  })

  it('edit modal asks for institution, campus and admission year', () => {
    assert.match(page, /label="Institution"/)
    assert.match(page, /label="Campus"/)
    assert.match(page, /label="Admission year"/)
    assert.match(page, /editCampusOptions/)
  })

  it('includes the institution & campus matching workspace', () => {
    assert.match(page, /Institution & campus matching/)
    assert.match(page, /\/api\/campus\/institution-matching/)
    assert.match(page, /saveMatch/)
    assert.match(page, /Not sure — log call/)
    assert.match(page, /Match students/)
  })
})

describe('batch 78 — campus fellowship and campus care detail', () => {
  it('campus fellowship students table shows admission year, year on campus and campus', () => {
    const page = codeOf('apps/web/pages/youth/campus-fellowship.vue')
    assert.match(page, /admission_year/)
    assert.match(page, /year_on_campus/)
    assert.match(page, /campus/)
    assert.match(page, /Admission year/)
    assert.match(page, /Year on campus/)
  })

  it('campus care detail edits institution, campus and admission year', () => {
    const page = codeOf('apps/web/pages/campus/students/[id].vue')
    assert.match(page, /yearOnCampus/)
    assert.match(page, /label="Institution"/)
    assert.match(page, /label="Campus"/)
    assert.match(page, /label="Admission year"/)
  })

  it('youth dashboard includes undergraduate admission year / level / year-on-campus counts', () => {
    const page = codeOf('apps/web/pages/youth/dashboard.vue')
    assert.match(page, /Undergrad by admission year/)
    assert.match(page, /Undergrad by level/)
    assert.match(page, /Undergrad year on campus/)
    assert.match(page, /byAdmissionYear/)
    assert.match(page, /byYearOnCampus/)
  })
})

describe('batch 78 — checklist template editing for all + ordering + admissions link', () => {
  it('global template editor supports year 0 (all years) and move up/down', () => {
    const modal = codeOf('apps/web/components/CandidateChecklistTemplateModal.vue')
    assert.match(modal, /All years \(default template\)/)
    assert.match(modal, /moveItem/)
    assert.match(modal, /moveGroup/)
    assert.match(modal, /Move item up/)
    assert.match(modal, /Move item down/)
    assert.match(modal, /\/api\/youth\/trackers\/checklists\/template/)
    const candidateModal = codeOf('apps/web/components/CandidateChecklistModal.vue')
    assert.match(candidateModal, /moveItem/)
    assert.match(candidateModal, /moveGroup/)
    const shared = codeOf('apps/web/server/utils/youth-checklists.ts')
    assert.match(shared, /templates\.get\(year\) \?\? templates\.get\(0\)/)
    const down = sqlOf(DOWN_274)
    assert.match(down, /refusing to roll back all-years checklist template/)
    assert.ok(existsSync(path.join(root, MIGRATION_274)))
  })

  it('school leavers and checklist pages expose edit-template button', () => {
    for (const route of [
      'apps/web/pages/youth/trackers/school-leavers.vue',
      'apps/web/pages/youth/trackers/checklists.vue',
    ]) {
      const page = codeOf(route)
      assert.match(page, /CandidateChecklistTemplateModal/)
      assert.match(page, /Edit checklist template/)
    }
  })

  it('admissions page has a visible navigation link', () => {
    const tabs = codeOf('apps/web/components/YouthTrackerTabs.vue')
    assert.match(tabs, /Admissions/)
    assert.match(tabs, /\/youth\/trackers\/admissions/)
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /to: '\/youth\/trackers\/admissions'/)
  })
})
