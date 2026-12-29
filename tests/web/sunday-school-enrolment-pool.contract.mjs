/**
 * Sunday School enrolment pool contract (Dec 2026).
 *
 * Gender-restricted classes only show eligible students (female-only shows
 * females, male-only shows males), students enrolled in ANY class are
 * excluded from every other class's pool until unenrolled, the pool is
 * paginated over the eligible set with a larger page size, and enrolled rows
 * display names rather than raw person ids.
 *
 * Run: node --test tests/web/sunday-school-enrolment-pool.contract.mjs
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

const PAGE = 'apps/web/pages/sunday-school/[id].vue'
const POOL = 'apps/web/server/api/sunday-school/[id]/pool.get.ts'
const UTILS = 'apps/web/server/utils/sunday-school.ts'

describe('sunday school class page', () => {
  const src = codeOf(PAGE)

  it('loads the eligible pool endpoint instead of the unfiltered people list', () => {
    assert.match(src, /api\/sunday-school\/\$\{id\}\/pool/)
    assert.match(src, /const studentLimit = 50/)
    assert.match(src, /studentPageCount/)
  })

  it('shows enrolled students by display name, never raw person ids', () => {
    const enrolledBlock = src.slice(
      src.indexOf('v-for="student in enrolledRows"'),
      src.indexOf('Branch pool'),
    )
    assert.match(enrolledBlock, /\{\{ student\.display_name \}\}/)
    assert.doesNotMatch(enrolledBlock, /personName\(student\)/)
  })

  it('excludes already-enrolled students from the pool', () => {
    assert.match(src, /enrolledIds/)
    assert.match(src, /if \(enrolledIds\.value\.has\(person\.id\)\) return false/)
    assert.match(src, /Unenrol a student above to\s+return them to the pool/)
  })
})

describe('sunday school eligible pool route', () => {
  const src = codeOf(POOL)

  it('requires class and people read grants and scopes the class', () => {
    assert.match(src, /requireCan\(scope, \x27sunday_school_classes\x27, \x27read\x27\)/)
    assert.match(src, /requireCan\(scope, \x27people\x27, \x27read\x27\)/)
    assert.match(src, /findSundayClass\(event, scope, id\)/)
    assert.match(src, /allEnrolledPersonIds\(event, scope\)/)
  })

  it('filters gender-restricted classes to the eligible gender', () => {
    assert.match(src, /cls\.gender === \x27male\x27 \|\| cls\.gender === \x27female\x27/)
    assert.match(src, /gender \? \{ gender: \{ _eq: gender \} \} : undefined/)
    assert.match(src, /if \(gender && personGender !== gender\) return false/)
  })

  it('excludes students already enrolled in any class until unenrolled', () => {
    assert.match(src, /id: \{ _nin: \[\.\.\.enrolledIds\] \}/)
    assert.match(src, /if \(!personId \|\| enrolledIds\.has\(personId\)\) return false/)
    const utils = codeOf(UTILS)
    assert.match(utils, /export async function allEnrolledPersonIds/)
    assert.match(utils, /'sunday_school_enrolments'/)
    assert.match(utils, /filter: \{\}/)
  })

  it('enrolling prevents silently stealing a student from another class', () => {
    const enrol = codeOf('apps/web/server/api/sunday-school/[id]/enrol.post.ts')
    assert.match(enrol, /already_enrolled/)
    assert.match(enrol, /existing && existing\.class !== id/)
  })

  it('applies the strict age band and paginates the eligible set at 50', () => {
    assert.match(src, /ageFromDob/)
    assert.match(src, /cls\.age_min != null && age < cls\.age_min/)
    assert.match(src, /cls\.age_max != null && age > cls\.age_max/)
    assert.match(src, /Number\(query\.limit\) \|\| 50/)
    assert.match(src, /const total = eligible\.length/)
    assert.match(src, /meta: \{ total, page, limit \}/)
  })

  it('returns names for each pool row', () => {
    assert.match(src, /display_name: displayName/)
    assert.match(
      src,
      /preferred \|\| \[first, last\]\.filter\(Boolean\)\.join\(\x27 \x27\)/,
    )
  })
})

describe('sunday school enrolment rules', () => {
  it('class lookup includes null-branch area classes for branch staff', () => {
    const src = codeOf(UTILS)
    assert.match(
      src,
      /_or: \[\{ branch: \{ _in: scope\.branchIds \} \}, \{ branch: \{ _null: true \} \}\]/,
    )
  })

  it('server-side enrolment still rejects gender mismatches', () => {
    const src = codeOf(UTILS)
    assert.match(src, /gender_mismatch/)
    assert.match(src, /const wants = classRow\.gender \?\? \x27all\x27/)
  })
})
