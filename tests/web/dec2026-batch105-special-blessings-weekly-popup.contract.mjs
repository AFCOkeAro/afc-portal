import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 105 — special-program blessings and weekly sheet popup headcount', () => {
  it('shows the Record of blessings form for special-program attendance', () => {
    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(
      weekly,
      /v-if="\s*kind === 'sunday' \|\| kind === 'special' \|\| kind === 'conference_centre'\s*"/,
    )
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

  it('opens the weekly sheet as the Capture headcount popup on the attendance page', () => {
    assert.ok(
      existsSync(path.join(root, 'apps/web/components/AttendanceWeeklyModal.vue')),
    )
    const modal = read('apps/web/components/AttendanceWeeklyModal.vue')
    assert.match(modal, /title="Capture headcount"/)
    assert.match(modal, /new URLSearchParams\(\{ embedded: '1' \}\)/)
    assert.match(modal, /return `\/attendance\/weekly\?\$\{params\.toString\(\)\}`/)
    assert.match(modal, /<iframe/)
    assert.match(modal, /afc-attendance-saved/)
    assert.match(modal, /window\.addEventListener\('message', onMessage\)/)

    const page = read('apps/web/pages/attendance/index.vue')
    assert.match(page, /<AttendanceWeeklyModal\s+v-model:open="showForm"/)
    assert.doesNotMatch(page, /<AttendanceFormModal\s+v-model:open="showForm"/)

    const weekly = read('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /route\.query\.embedded === '1'/)
    assert.match(
      weekly,
      /window\.parent\.postMessage\(\s*\{ type: 'afc-attendance-saved' \},/,
    )
    assert.match(weekly, /<PageHeader\s+v-if="!embedded"/)
    assert.match(weekly, /v-if="!embedded"\s+to="\/attendance"\s+color="neutral"/)
    assert.match(weekly, /body\.attendance-weekly-embedded header/)
  })
})
