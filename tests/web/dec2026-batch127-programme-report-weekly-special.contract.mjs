import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 127 — programme report chunked reads and weekly special program selection', () => {
  it('chunks large relation id filters in the programme report to avoid oversized request headers', () => {
    const src = read('apps/web/server/utils/programme-report.ts')
    assert.match(src, /RELATION_QUERY_CHUNK = 80/)
    assert.match(src, /async function listByInFilter/)
    assert.match(src, /Array\.from\(/)
    assert.match(src, /unique\.slice\(/)
    assert.match(src, /Promise\.all\(\s*chunks\.map/)
    assert.match(
      src,
      /listByInFilter<Record<string, unknown>>\(\s*event,\s*scope,\s*'attendance_sessions',\s*\{/,
    )
    assert.match(src, /field: 'sheet_id'/)
    assert.match(src, /'attendance_counts',\s*\{\s*field: 'session'/)
    assert.doesNotMatch(src, /filter: \{ sheet_id: \{ _in: ids \} \}/)
    assert.doesNotMatch(src, /filter: \{ session: \{ _in: sessionIds \} \}/)
  })

  it('allows all special programme types in the weekly Special Programs form and syncs the selected tab', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS/)
    assert.match(weekly, /specialProgramOptions = computed\(\(\) =>/)
    assert.match(
      weekly,
      /isRetreatRallyProgramme\(specialProgram\.value\)\s*\?\s*ATTENDANCE_RETREAT_RALLY_PROGRAMS/,
    )
    assert.match(weekly, /return 'wedding'/)
    assert.match(weekly, /programChanged/)
    assert.match(weekly, /specialReloadLock = true/)
    assert.match(weekly, /specialProgram\.value = String\(nextProgram\)/)
    assert.match(weekly, /if \(kindChanged\) kind\.value = targetKind/)
  })
})
