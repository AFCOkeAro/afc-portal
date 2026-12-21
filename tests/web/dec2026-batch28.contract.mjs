/**
 * AFC-1476 Dec 2026 batch 28 contract:
 * - The Telegram mini app can embed same-origin portal modules: CSP frame-src
 *   allows 'self', frame-ancestors is same-origin and the edge Caddyfiles do
 *   not send X-Frame-Options DENY.
 * - Badges carry room details for participants with an allocated room:
 *   print jobs snapshot room_name as well as room_code, the badge template has
 *   a show_room toggle (default true), the browser badge page and TSPL print
 *   agent render the room line, and {room_name}/{room_code} tokens still work.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { buildTspl } from '../../scripts/print-agent.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('embedded Telegram modules are allowed by same-origin framing', () => {
  it('middleware allows same-origin frames and still blocks cross-origin framing', () => {
    const headers = read('apps/web/server/middleware/security-headers.ts')
    assert.match(headers, /x-frame-options['"]*,\s*['"]SAMEORIGIN/)
    assert.match(headers, /frame-ancestors 'self'/)
    assert.match(headers, /frame-src 'self' https:\/\/challenges\.cloudflare\.com/)
    assert.doesNotMatch(headers, /frame-ancestors 'none'/)
    assert.doesNotMatch(headers, /x-frame-options['"]*,\s*['"]DENY/)
  })

  it('edge Caddyfiles allow same-origin framing instead of DENY', () => {
    for (const file of ['services/directus/Caddyfile', 'services/staging/Caddyfile']) {
      const caddy = read(file)
      assert.match(caddy, /X-Frame-Options "SAMEORIGIN"/, file)
      assert.doesNotMatch(caddy, /X-Frame-Options "DENY"/, file)
    }
  })

  it('the security-headers contract pins the same-origin policy', () => {
    const contractSrc = read('tests/web/security-headers.contract.mjs')
    assert.match(contractSrc, /SAMEORIGIN/)
    assert.match(contractSrc, /frame-ancestors 'self'/)
    assert.match(contractSrc, /frame-src 'self'/)
  })
})

describe('badge template rooms for allocated participants', () => {
  it('ships migration 0250, rollback and DB suite for room_name/show_room', () => {
    const rel = 'services/directus/schema/migrations/20261221_0250_badge_room_details.sql'
    assert.ok(existsSync(path.join(root, rel)))
    const sql = read(rel)
    assert.match(sql, /event_print_jobs[\s\S]*ADD COLUMN IF NOT EXISTS room_name text/)
    assert.match(
      sql,
      /event_print_templates[\s\S]*ADD COLUMN IF NOT EXISTS show_room boolean NOT NULL DEFAULT true/,
    )
    assert.match(
      sql,
      /GRANT INSERT \(room_name\), UPDATE \(room_name\) ON event_print_jobs/,
    )
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261221_0250_badge_room_details.down.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/184_badge_room_details.sql')))
  })

  it('template defaults, designer, badge page and API persist the Room toggle', () => {
    const shared = read('packages/shared/src/badge-layout.ts')
    assert.match(shared, /show_room: true/)
    assert.match(shared, /export function formatBadgeRoom/)
    assert.match(shared, /room_name/)
    const layout = read('apps/web/components/BadgeLayout.vue')
    assert.match(layout, /showRoom\?: boolean/)
    assert.match(layout, /formatBadgeRoom/)
    assert.match(layout, /Room: \$\{room\}/)
    const designer = read('apps/web/components/EventBadgeDesigner.vue')
    assert.match(designer, /show_room: boolean/)
    assert.match(designer, /Room \(if allocated\)/)
    assert.match(designer, /:show-room="template\.show_room"/)
    const badge = read('apps/web/pages/events/[id]/badge.vue')
    assert.match(badge, /show_room: boolean/)
    assert.match(badge, /showRoom/)
    assert.match(badge, /:show-room="showRoom"/)
    const put = read('apps/web/server/api/events/[id]/print-template.put.ts')
    assert.match(put, /show_room: z\.boolean\(\)\.optional\(\)/)
    assert.match(put, /show_room: merged\.show_room/)
  })

  it('print jobs snapshot room_name and the queue/badge links carry it', () => {
    const jobs = read('apps/web/server/api/events/[id]/print-jobs/index.post.ts')
    assert.match(jobs, /room_name: room\?\.name \?\? null/)
    const eventPrint = read('apps/web/server/utils/event-print.ts')
    assert.match(eventPrint, /room_name\?: string \| null/)
    assert.match(eventPrint, /'room_name'/)
    const queue = read('apps/web/pages/events/[id]/print-queue.vue')
    assert.match(queue, /room_name\?: string \| null/)
    assert.match(queue, /room_name: job\.room_name \?\? ''/)
    assert.match(queue, /function roomLabel/)
    const kiosk = read('apps/web/pages/events/[id]/kiosk.vue')
    assert.match(kiosk, /room_name: row\.room\?\.name \?\? ''/)
    const staff = read('apps/web/pages/events/[id].vue')
    assert.match(staff, /room_name: checkinBadge\.value\.roomName/)
  })

  it('the TSPL print agent renders the room line and room tokens for allocated rooms', () => {
    const job = {
      id: 'job-room',
      ticket_code: 'YSTC26-ROOM',
      participant_name: 'Ada Obi',
      event_name: 'Youth Camp',
      branch_name: 'Oke Aro',
      team_name: 'Gold',
      category_name: 'Youth',
      room_code: 'A1',
      room_name: 'Flat A1',
    }
    const withRoom = buildTspl(job, { show_room: true })
    assert.match(withRoom, /Room: Flat A1/)
    const withCodeOnly = buildTspl({ ...job, room_name: '' }, { show_room: true })
    assert.match(withCodeOnly, /Room: A1/)
    const hidden = buildTspl(job, { show_room: false })
    assert.doesNotMatch(hidden, /Room:/)
    const dayAttendee = buildTspl(
      { ...job, room_code: null, room_name: null },
      { show_room: true },
    )
    assert.doesNotMatch(dayAttendee, /Room:/)
    const tokenLine = buildTspl(job, {
      show_room: false,
      extra_lines: [
        {
          text: 'Room {room_name} ({room_code})',
          x_mm: 27,
          y_mm: 35,
          width_mm: 31,
          font_size_mm: 2.6,
          align: 'center',
          bold: true,
        },
      ],
    })
    assert.match(tokenLine, /Room Flat A1 \(A1\)/)
  })
})
