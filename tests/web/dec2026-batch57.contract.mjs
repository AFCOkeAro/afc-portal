/**
 * AFC-1476 Dec 2026 batch 57 contract:
 * public event detail query selects the 0247 check-in window fields, and the
 * public events-read policies must include them or Directus returns 403/503
 * and the event schedule disappears from the website.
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
  'services/directus/schema/migrations/20261223_0261_public_event_schedule_fields.sql'

describe('Public event schedule field permissions', () => {
  it('0261 appends both 0247 check-in window fields to public policies', () => {
    assert.ok(exists(MIGRATION))
    assert.ok(
      exists(
        'services/directus/schema/migrations/rollback/20261223_0261_public_event_schedule_fields.down.sql',
      ),
    )
    assert.ok(exists('tests/db/192_public_event_schedule_fields.sql'))
    const sql = codeOf(MIGRATION)
    assert.match(sql, /session_checkin_cutoff_minutes_after_start/)
    assert.match(sql, /session_list_hide_minutes_after_end/)
    assert.match(sql, /afc-public-reader/)
    assert.match(sql, /portal-public-feed/)
    assert.match(sql, /dp\.fields <> '\*'/)
    assert.match(sql, /dp\.collection = 'events'/)
    assert.match(sql, /dp\.action = 'read'/)
  })

  it('public event detail route still requests both fields and serves schedule', () => {
    const route = codeOf('apps/web/server/api/public/events/[id].get.ts')
    assert.match(route, /session_checkin_cutoff_minutes_after_start/)
    assert.match(route, /session_list_hide_minutes_after_end/)
    assert.match(route, /public_visible: \{ _eq: true \}/)
    assert.match(route, /schedule: atPublic\(row\.schedule_visibility\) \? publicSchedule : null/)
  })
})
