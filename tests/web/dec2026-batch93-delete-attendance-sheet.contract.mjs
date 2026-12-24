import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)
describe('batch 93 — super admin delete for saved attendance sheets', () => {
  it('ships a super-admin-only DELETE endpoint with cascade cleanup', () => {
    const rel = 'apps/web/server/api/attendance/sheets/[id].delete.ts'
    assert.ok(existsSync(path.join(root, rel)))
    const src = read(rel)
    has(rel, "scope.roles.includes('super_admin')")
    has(rel, 'super_admin_required')
    has(rel, 'directusAdminToken')
    has(rel, '/items/attendance_sessions/${')
    has(rel, '/items/attendance_sheets/${')
    has(rel, "method: 'DELETE'")
    assert.ok(
      src.indexOf('/items/attendance_sessions/') <
        src.lastIndexOf('/items/attendance_sheets/${encodeURIComponent(id)}'),
    )
  })
  it('exposes Delete to super admins in Past attendance with confirmation', () => {
    const ui = read('apps/web/pages/attendance/weekly/index.vue')
    has('apps/web/pages/attendance/weekly/index.vue', 'canDeleteAttendance')
    has('apps/web/pages/attendance/weekly/index.vue', "roles.includes('super_admin')")
    has('apps/web/pages/attendance/weekly/index.vue', 'askDeleteHistoryRow')
    has('apps/web/pages/attendance/weekly/index.vue', 'confirmDeleteHistoryRow')
    has('apps/web/pages/attendance/weekly/index.vue', 'Delete permanently')
    has(
      'apps/web/pages/attendance/weekly/index.vue',
      'api.remove(`/api/attendance/sheets/${target.id}`)',
    )
    has('apps/web/pages/attendance/weekly/index.vue', 'v-if="canDeleteAttendance"')
  })
})
