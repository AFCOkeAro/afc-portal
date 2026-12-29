import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 105 — special-program blessings and weekly sheet popup headcount', () => {
  it('shows the previous-edit blessings form for saved services and special programmes', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /showBlessings/)
    assert.match(weekly, /kind === 'special' \|\| kind === 'conference_centre'/)
    assert.match(weekly, /Edit blessings \(previous edit\)/)
    assert.match(
      weekly,
      /blessings: \{\s*salvation: numOrNull\(blessings\.value\.salvation\)/,
    )
    assert.match(weekly, /special_program: specialProgram\.value/)
  })

  it('loads the matching special-program sheet and refreshes history after saving blessings', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /special_program: specialProgram\.value/)
    assert.match(weekly, /watch\(specialProgram, async \(\) => \{/)
    const api = read('apps/web/server/api/attendance/sheets/index.get.ts')
    assert.match(api, /specialProgram\?: string/)
    assert.match(api, /and\.push\(\{ special_program: \{ _eq: specialProgram \} \}\)/)
    assert.match(api, /findSheet\(event, access, branch, date, kind, specialProgram\)/)
  })

  it('opens the weekly sheet from the unified Record submenu instead of a popup button', () => {
    assert.ok(
      existsSync(path.join(root, 'apps/web/components/AttendanceWeeklyModal.vue')),
    )
    const page = read('apps/web/pages/attendance/index.vue')
    assert.match(page, /recordTabs/)
    assert.match(page, /recordIframeSrc/)
    assert.match(page, /'worship'/)
    assert.match(page, /<iframe/)
    assert.doesNotMatch(page, /label="Single service form"/)
    assert.doesNotMatch(page, /<AttendanceFormModal/)

    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /route\.query\.embedded === '1'/)
    assert.match(weekly, /route\.query\.capture === '1'/)
    assert.match(weekly, /route\.query\.past === '1'/)
    assert.match(
      weekly,
      /window\.parent\.postMessage\(\s*\{ type: 'afc-attendance-saved' \},/,
    )
    assert.match(weekly, /<PageHeader\s+v-if="!embedded"/)
    assert.match(weekly, /body\.attendance-weekly-embedded header/)
  })
})
