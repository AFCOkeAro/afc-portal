/**
 * Batch 60 contract — Weekly Teaching Roster + central Teachers Conference
 * assignment.
 *
 * The roster is per Sunday (no permanent class teacher): saving writes only
 * that Sunday's class registers (teacher + assistant) and never touches the
 * legacy class teacher column. The same board is rendered under Sunday
 * School → Weekly Teaching Roster and inside Teacher's Conference.
 *
 * Run: node --test tests/web/teaching-roster.contract.mjs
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
const exists = (rel) => existsSync(path.join(root, rel))

const UTIL = 'apps/web/server/utils/teaching-roster.ts'
const GET = 'apps/web/server/api/sunday-school/teaching-roster.get.ts'
const PUT = 'apps/web/server/api/sunday-school/teaching-roster.put.ts'
const BOARD = 'apps/web/components/TeachingRosterBoard.vue'
const PAGE = 'apps/web/pages/sunday-school/teaching-roster.vue'
const CONFERENCE = 'apps/web/pages/sunday-school/teachers-conference.vue'
const NAV = 'apps/web/utils/navigation.ts'
const SCHEMA = 'packages/shared/src/schemas/sunday-school.ts'

describe('batch 60: weekly teaching roster is per-Sunday only', () => {
  it('shared schema validates date + class assignments and caps the list', () => {
    const src = codeOf(SCHEMA)
    assert.match(src, /teachingRosterAssignmentSchema/)
    assert.match(src, /teacher_person: uuidSchema\.nullable\(\)\.optional\(\)/)
    assert.match(src, /teacher_assistant_person: uuidSchema\.nullable\(\)\.optional\(\)/)
    assert.match(src, /teachingRosterSaveSchema/)
    assert.match(
      src,
      /assignments: z\.array\(teachingRosterAssignmentSchema\)\.max\(500\)/,
    )
  })

  it('loader lists active classes and that Sunday’s registers across the branch', () => {
    const src = codeOf(UTIL)
    assert.match(src, /export async function loadTeachingRoster/)
    assert.match(src, /status: \{ _eq: 'active' \}/)
    assert.match(src, /sunday_school_registers/)
    assert.match(src, /service_date: \{ _eq: serviceDate \}/)
    assert.match(src, /fetchTeachingWorkers/)
    assert.match(src, /has_register/)
    assert.match(src, /assigned_count/)
    assert.match(src, /missing_count/)
  })

  it('saving updates existing registers, creates only assigned ones and skips blanks', () => {
    const src = codeOf(UTIL)
    assert.match(src, /export async function saveTeachingRoster/)
    assert.match(src, /assertSundayServiceDate/)
    assert.match(src, /if \(!teacher && !assistant\) \{\s*skipped \+= 1\s*continue\s*\}/)
    assert.match(src, /updateItem\([\s\S]*?'sunday_school_registers'/)
    assert.match(src, /createItem\([\s\S]*?'sunday_school_registers'/)
    assert.match(src, /assertTeachingWorker/)
    assert.match(src, /can\(scope, 'sunday_school_registers', 'create'\)/)
    assert.match(src, /can\(scope, 'sunday_school_registers', 'update'\)/)
  })

  it('never writes a permanent teacher back to classes', () => {
    const src = codeOf(UTIL)
    assert.doesNotMatch(src, /updateItem\([\s\S]*?'sunday_school_classes'/)
    assert.doesNotMatch(src, /createItem\([\s\S]*?'sunday_school_classes'/)
    assert.doesNotMatch(src, /teacher:\s*(teacher|person)/)
  })

  it('rejects non-Sunday dates with a named 422', () => {
    const src = codeOf(UTIL)
    assert.match(src, /date\.getDay\(\) !== 0/)
    assert.match(src, /code: 'not_a_sunday'/)
  })
})

describe('batch 60: roster API routes', () => {
  it('GET is scoped, requires class + register read and loads the roster', () => {
    const src = codeOf(GET)
    assert.match(src, /getPortalScope/)
    assert.match(src, /requireCan\(scope, 'sunday_school_classes', 'read'\)/)
    assert.match(src, /requireCan\(scope, 'sunday_school_registers', 'read'\)/)
    assert.match(src, /loadTeachingRoster/)
    assert.match(src, /service_date must be YYYY-MM-DD/)
  })

  it('PUT validates the body and requires register create or update', () => {
    const src = codeOf(PUT)
    assert.match(src, /teachingRosterSaveSchema/)
    assert.match(src, /can\(scope, 'sunday_school_registers', 'create'\)/)
    assert.match(src, /can\(scope, 'sunday_school_registers', 'update'\)/)
    assert.match(src, /saveTeachingRoster/)
    assert.match(src, /throwValidation/)
  })
})

describe('batch 60: roster surfaces', () => {
  it('sidebar exposes Weekly Teaching Roster under Sunday School', () => {
    const src = codeOf(NAV)
    const at = src.indexOf("to: '/sunday-school/teaching-roster'")
    assert.ok(at !== -1)
    const slice = src.slice(Math.max(0, at - 220), at + 220)
    assert.match(slice, /label: 'Weekly Teaching Roster'/)
    assert.match(slice, /requires: \['sunday_school_registers', 'read'\]/)
    assert.match(slice, /group: 'sunday_school'/)
  })

  it('has a dedicated hub page with the shared board', () => {
    assert.ok(exists(PAGE))
    const src = codeOf(PAGE)
    assert.match(
      src,
      /SectionHubTabs group="sunday_school" active="\/sunday-school\/teaching-roster"/,
    )
    assert.match(src, /<TeachingRosterBoard/)
  })

  it('Teachers Conference embeds the same board as the central assignment screen', () => {
    const src = codeOf(CONFERENCE)
    assert.match(src, /import TeachingRosterBoard/)
    assert.match(src, /<TeachingRosterBoard/)
    assert.match(src, /Central weekly teaching assignment/)
    assert.match(src, /:branch="rosterBranch"/)
    assert.match(src, /:service-date="rosterSunday"/)
    assert.match(src, /lock-branch/)
    assert.match(src, /nextSundayIso/)
  })

  it('the board offers teacher + assistant pickers and saves the roster', () => {
    const src = codeOf(BOARD)
    assert.match(src, /Teacher of the day/)
    assert.match(src, /Assistant \(optional\)/)
    assert.match(src, /Save roster/)
    assert.match(src, /\/api\/sunday-school\/teaching-roster/)
    assert.match(src, /api\.put/)
    assert.match(src, /No\s+permanent\s+class\s+teacher\s+is\s+stored/)
    assert.match(src, /teacher_assistant_person/)
    assert.match(src, /Open register/)
  })

  it('Sunday School index links to the roster page', () => {
    const src = codeOf('apps/web/pages/sunday-school/index.vue')
    assert.match(src, /to="\/sunday-school\/teaching-roster"/)
    assert.match(src, /Weekly teaching roster/)
  })
})
