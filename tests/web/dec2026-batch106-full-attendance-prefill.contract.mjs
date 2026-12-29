import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 106 — full attendance prefill and one unified capture form', () => {
  it('maps legacy single-service sessions into the weekly sheet and returns prefill when no sheet exists', () => {
    const get = read('apps/web/server/api/attendance/sheets/index.get.ts')
    assert.match(get, /LEGACY_SERVICE_KEY_BY_KIND/)
    assert.match(get, /sunday_service: 'devotional_adults'/)
    assert.match(get, /prayer_session: 'prayer_room'/)
    assert.match(get, /export function legacyWeeklyServiceKey/)
    assert.match(get, /sheet_id: \{ _null: true \}/)
    assert.match(get, /event: \{ _null: true \}/)
    assert.match(get, /const mappedLegacy = legacyRows\.filter/)
    assert.match(get, /const prefillSheet: Record<string, unknown> = \{/)
    assert.match(get, /id: ''/)
    assert.match(get, /assembleWeeklySheet\(event, access, prefillSheet, mappedLegacy\)/)
  })

  it('adopts the matching legacy session when saving the full weekly sheet', () => {
    const put = read('apps/web/server/api/attendance/sheets/index.put.ts')
    assert.match(put, /LEGACY_SESSION_TYPES_BY_SERVICE/)
    assert.match(put, /devotional_adults: \['devotional', 'sunday_service'\]/)
    assert.match(put, /sheet_id: \{ _null: true \}/)
    assert.match(put, /session_type: \{ _in: legacyTypes \}/)
    assert.match(put, /existingSession = legacy\.data\[0\]/)
  })

  it('renders prefill rows on the weekly page and treats an unsaved prefill as a new sheet', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /loadedSheetId\.value = sheet\.id \|\| null/)
    assert.match(weekly, /const newcomersAt = target\.rows\.findIndex/)
    assert.match(weekly, /customSsRows\.value\.push\(/)
    assert.match(weekly, /else target\.rows\.push\(restored\)/)
  })

  it('replaces the old single-service form with the Record → Retreats & Rally capture form', () => {
    const page = read('apps/web/pages/attendance/index.vue')
    assert.doesNotMatch(page, /const showLegacyForm = ref\(false\)/)
    assert.doesNotMatch(page, /label="Single service form"/)
    assert.match(page, /recordTab === 'retreats_rally'/)
    assert.match(page, /ATTENDANCE_RETREAT_RALLY_PROGRAMS|retreats_rally/)
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /ATTENDANCE_RETREAT_RALLY_PROGRAMS/)
    assert.match(weekly, /costBreakdown/)
  })
})
