/**
 * AFC-1476 Dec 2026 batch 134 contract:
 * - The super-admin DELETE /api/attendance/sheets/:id route was failing with
 *   permission denied because directus_app lacked DELETE on attendance_sheets.
 * - Migration 0302 grants DELETE only on attendance_sheets, with a guarded
 *   rollback and DB suite 216.
 * - The route deletes the sheet first and then its captured sessions so a
 *   failed sheet delete cannot strand a sheet after removing sessions.
 *
 * Run: node --test tests/web/dec2026-batch134-attendance-delete-grant.contract.mjs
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
    .replace(/\/\/.*\n?/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

const MIGRATION =
  'services/directus/schema/migrations/20261230_0302_attendance_sheet_delete_grant.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261230_0302_attendance_sheet_delete_grant.down.sql'
const ROUTE = 'apps/web/server/api/attendance/sheets/[id].delete.ts'

describe('attendance sheet delete grant (0302)', () => {
  it('grants DELETE on attendance_sheets with rollback and DB suite', () => {
    assert.ok(exists(MIGRATION))
    const src = codeOf(MIGRATION)
    assert.match(src, /GRANT DELETE ON attendance_sheets TO directus_app/)
    assert.ok(exists(DOWN))
    assert.match(codeOf(DOWN), /REVOKE DELETE ON attendance_sheets FROM directus_app/)
    assert.ok(exists('tests/db/216_attendance_sheet_delete_grant.sql'))
  })

  it('route deletes the sheet before its linked sessions', () => {
    const src = codeOf(ROUTE)
    assert.match(src, /scope\.roles\.includes\('super_admin'\)/)
    const sheetDelete = src.indexOf('/items/attendance_sheets/${encodeURIComponent(id)}')
    const sessionDelete = src.indexOf('/items/attendance_sessions/${encodeURIComponent')
    assert.ok(sheetDelete >= 0, 'route deletes the sheet')
    assert.ok(sessionDelete >= 0, 'route deletes linked sessions')
    assert.ok(
      sheetDelete < sessionDelete,
      'sheet delete happens before linked-session deletes so failures do not strand partial data',
    )
  })
})
