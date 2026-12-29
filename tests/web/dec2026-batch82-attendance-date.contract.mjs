/**
 * Batch 82 contract — editing an existing attendance sheet's date moves the
 * sheet and its linked sessions instead of loading a blank sheet.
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

describe('batch 82 — attendance sheet date correction', () => {
  const page = codeOf('apps/web/pages/attendance/weekly/index.vue')
  const route = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')

  it('keeps the loaded sheet when its date changes and flags the move on save', () => {
    assert.match(page, /const loadedSheetDate = ref<string \| null>\(null\)/)
    assert.match(page, /const pendingDateMove = computed/)
    assert.match(page, /handleServiceDateChange/)
    assert.match(
      page,
      /if \(loadedSheetId\.value \|\| kind\.value === 'special'\) return/,
    )
    assert.match(page, /@change="handleServiceDateChange"/)
    assert.doesNotMatch(page, /@change="loadSheet"/)
    assert.match(page, /Date will move on save/)
    assert.match(page, /update its linked attendance sessions/)
    assert.match(
      page,
      /loadedSheetDate\.value = sheet\.service_date \?\? serviceDate\.value/,
    )
    assert.match(page, /loadedSheetDate\.value = serviceDate\.value/)
    assert.match(page, /id: loadedSheetId\.value \?\? undefined/)
  })

  it('server updates the sheet and linked session dates with a conflict guard', () => {
    assert.match(route, /sheet_date_conflict/)
    assert.match(route, /id: \{ _neq: sheetId \}/)
    assert.match(route, /service_date: \{ _eq: form\.service_date \}/)
    assert.match(route, /kind: \{ _eq: form\.kind \}/)
    assert.match(route, /session_date: form\.service_date/)
    assert.match(route, /visit_date: form\.service_date/)
  })
})
