/**
 * AFC-1476 Dec 2026 batch 5 contract:
 * - badge print parity, flexible token lines and room code tokens
 * - room codes + mass room move
 * - repeat check-in accommodation prompt suppression
 * - outdoor/off-site session check-in and return-check filtering
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { buildTspl } from '../../scripts/print-agent.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('flexible badge designer and print parity', () => {
  it('adds migration 0231 with flexible template, room code and check-in columns', () => {
    const file =
      'services/directus/schema/migrations/20261219_0231_badge_flex_room_code_checkin.sql'
    assert.ok(existsSync(path.join(root, file)))
    assert.ok(
      existsSync(path.join(root, 'tests/db/176_badge_flex_room_code_checkin.sql')),
    )
    const migration = read(file)
    for (const col of [
      'room_code',
      'category_name',
      'name_font_family',
      'name_bold',
      'show_event',
      'show_name',
      'show_qr',
      'show_code',
      'show_category',
      'extra_lines',
      'accommodation_needed',
    ]) {
      assert.match(migration, new RegExp(col))
    }
    assert.match(
      migration,
      /GRANT INSERT \(room_code, category_name\), UPDATE \(room_code, category_name\) ON event_print_jobs/,
    )
    assert.match(
      migration,
      /GRANT UPDATE \(accommodation_needed\) ON event_registrations/,
    )
  })

  it('custom lines support tokens, alignment, font style/size and bold', () => {
    const shared = read('packages/shared/src/badge-layout.ts')
    assert.match(shared, /export interface BadgeExtraLine/)
    assert.match(shared, /export function expandBadgeTokens/)
    assert.match(shared, /room_code/)
    assert.match(shared, /branch/)
    const creator = read('apps/web/components/EventBadgeDesigner.vue')
    assert.match(creator, /Custom lines — merge fields freely/)
    assert.match(creator, /addLine\(\)/)
    assert.match(creator, /v-model="line\.text"/)
    assert.match(creator, /v-model\.number="line\.font_size_mm"/)
    assert.match(creator, /v-model="line\.align"/)
    assert.match(creator, /v-model="line\.font_family"/)
    assert.match(creator, /v-model="line\.bold"/)
    assert.match(creator, /Room code/)
    assert.match(creator, /template\.name_font_family/)
    assert.match(creator, /template\.name_bold/)
  })

  it('BadgeLayout and print-template APIs carry every layout option', () => {
    const layout = read('apps/web/components/BadgeLayout.vue')
    assert.match(layout, /roomCode/)
    assert.match(layout, /expandBadgeTokens/)
    assert.match(layout, /extraLines/)
    assert.match(layout, /nameFontFamily/)
    assert.match(layout, /nameBold/)
    assert.match(layout, /showEvent/)
    assert.match(layout, /showName/)
    const get = read('apps/web/server/api/events/[id]/print-template.get.ts')
    assert.match(get, /DEFAULT_BADGE_TEMPLATE/)
    assert.match(get, /normalizeBadgeExtraLines/)
    const put = read('apps/web/server/api/events/[id]/print-template.put.ts')
    assert.match(put, /extra_line|extraLineSchema/)
    assert.match(put, /name_font_family/)
    assert.match(put, /show_event/)
    assert.match(put, /extra_lines/)
  })

  it('TSPL output matches the screen: title, centred bold name, code under QR, custom line', () => {
    const tspl = buildTspl(
      {
        id: 'job-1',
        ticket_code: 'YSTC26-TEST',
        participant_name: 'Oluwatobi Owolabi',
        event_name: '[Test] 2026 Youth Summit & Teen Camp',
        branch_name: 'Oke Aro',
        team_name: 'Jasper',
        room_code: 'A1',
        category_name: 'Youth',
      },
      {
        label_width_mm: 60,
        label_height_mm: 40,
        qr_x_mm: 3,
        qr_y_mm: 9,
        qr_cell: 8,
        name_x_mm: 27,
        name_y_mm: 18,
        name_font: '2',
        show_event: true,
        show_name: true,
        show_qr: true,
        show_code: true,
        show_branch: true,
        show_team: true,
        show_category: true,
        name_bold: true,
        extra_lines: [
          {
            text: '{branch}, {category} • {room_code}',
            x_mm: 27,
            y_mm: 35,
            width_mm: 31,
            font_size_mm: 2.6,
            align: 'center',
            bold: true,
          },
        ],
      },
    )
    assert.match(tspl, /TEXT .*"\[TEST\] 2026 YOUTH SUMMIT & TEEN CAMP"/)
    assert.match(tspl, /QRCODE 24,72,M,8,A,0,"YSTC26-TEST"/)
    assert.ok(tspl.indexOf('QRCODE') < tspl.indexOf('"YSTC26-TEST"'))
    const codeLines = tspl.match(/TEXT .*"YSTC26-TEST"/g) ?? []
    assert.ok(
      codeLines.length >= 2,
      'ticket code is printed bold (double strike) under the QR',
    )
    assert.match(tspl, /TEXT .*"0",0,\d+,\d+,"Oluwatobi"/)
    assert.match(tspl, /TEXT .*"0",0,\d+,\d+,"Owolabi"/)
    assert.match(tspl, /Oke Aro, Youth \| A1/)
    assert.match(tspl, /PRINT 1,1/)
  })

  it('honours font family and bold through TSPL2 fonts and visible weight', () => {
    const job = {
      ticket_code: 'YSTC26-TEST',
      participant_name: 'Oluwatobi Owolabi',
      event_name: 'Test',
      branch_name: 'Oke Aro',
      team_name: 'Jasper',
      category_name: 'Youth',
    }
    const serif = buildTspl(job, {
      label_width_mm: 60,
      label_height_mm: 40,
      qr_x_mm: 3,
      qr_y_mm: 9,
      qr_cell: 6,
      name_x_mm: 27,
      name_y_mm: 18,
      name_font: '3',
      name_font_family: 'serif',
      name_bold: true,
      extra_lines: [
        {
          text: '{branch}',
          x_mm: 27,
          y_mm: 35,
          width_mm: 31,
          font_size_mm: 2.6,
          align: 'center',
          font_family: 'serif',
          bold: false,
        },
      ],
    })
    assert.match(serif, /"ROMAN\.TTF"/)
    const regularSans = buildTspl(job, {
      label_width_mm: 60,
      label_height_mm: 40,
      qr_x_mm: 3,
      qr_y_mm: 9,
      qr_cell: 6,
      name_x_mm: 27,
      name_y_mm: 18,
      name_font: '3',
      name_font_family: 'sans',
      name_bold: false,
    })
    assert.doesNotMatch(regularSans, /"0",0,\d+,\d+,"Oluwatobi"/)
    assert.match(regularSans, /"3",0,1,1,"Oluwatobi/)
    const monoBold = buildTspl(job, {
      label_width_mm: 60,
      label_height_mm: 40,
      qr_x_mm: 3,
      qr_y_mm: 9,
      qr_cell: 6,
      name_x_mm: 27,
      name_y_mm: 18,
      name_font: '2',
      name_font_family: 'mono',
      name_bold: true,
    })
    const monoName = monoBold.match(/TEXT .*"Oluwatobi"/g) ?? []
    assert.ok(monoName.length >= 2, 'mono bold uses visible double-strike offset')
    const legacy = buildTspl(job, {
      label_width_mm: 60,
      label_height_mm: 40,
      qr_x_mm: 3,
      qr_y_mm: 9,
      qr_cell: 6,
      name_x_mm: 27,
      name_y_mm: 18,
      name_font: '2',
      name_bold: true,
      legacy_fonts: true,
    })
    assert.doesNotMatch(legacy, /"0",0,\d+,\d+,"Oluwatobi"/)
    const legacyName = legacy.match(/TEXT .*"Oluwatobi"/g) ?? []
    assert.ok(legacyName.length >= 2)
  })

  it('print jobs and badge links carry room code and category', () => {
    const jobs = read('apps/web/server/api/events/[id]/print-jobs/index.post.ts')
    assert.match(jobs, /roomForRegistration/)
    assert.match(jobs, /room_code: room\?\.room_code/)
    assert.match(jobs, /category_name: reg\.participant_category/)
    const eventPrint = read('apps/web/server/utils/event-print.ts')
    assert.match(eventPrint, /'room_code'/)
    assert.match(eventPrint, /'category_name'/)
    const queue = read('apps/web/pages/events/[id]/print-queue.vue')
    assert.match(queue, /room_code: job\.room_code/)
    assert.match(queue, /category: job\.category_name/)
  })
})

describe('room codes and mass room move', () => {
  it('room code is stored, editable and included in check-in room details', () => {
    const util = read('apps/web/server/utils/accommodation.ts')
    assert.match(util, /room_code/)
    assert.match(util, /room_code: input\.room_code/)
    assert.match(util, /room\.data\.room_code/)
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /label="Room code"/)
    assert.match(panel, /v-model="roomForm\.room_code"/)
    assert.match(panel, /Code \{\{ room\.room_code \}\}/)
  })

  it('mass move endpoint checks target capacity and moves all allocations', () => {
    const routePath = 'apps/web/server/api/events/[id]/rooms/[roomId]/move-all.post.ts'
    assert.ok(existsSync(path.join(root, routePath)))
    const route = read(routePath)
    assert.match(route, /target_room_id/)
    assert.match(route, /room_full/)
    assert.match(route, /moving\.length > remaining/)
    assert.match(route, /method: 'PATCH'/)
    assert.match(route, /body: \{ room: targetRoomId \}/)
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /function openMoveAll/)
    assert.match(panel, /async function saveMoveAll/)
    assert.match(panel, /Move all occupants/)
    assert.match(panel, /\/rooms\/\$\{room\.id\}\/move-all/)
  })
})

describe('repeat check-in accommodation prompt and outdoor sessions', () => {
  it('stores accommodation_needed and preview tells kiosk to skip asking again', () => {
    const checkin = read('apps/web/server/api/events/[id]/check-in.post.ts')
    assert.match(checkin, /'accommodation_needed'/)
    assert.match(checkin, /body\.preview === true/)
    assert.match(
      checkin,
      /preview: true,\s+already: alreadyAttended,\s+accommodation_needed: storedAccommodation/,
    )
    assert.match(checkin, /storedAccommodation === true/)
    assert.match(checkin, /staffAccommodationOverride/)
    assert.match(checkin, /accommodation_needed: providedAccommodation/)
    const kiosk = read('apps/web/pages/events/[id]/kiosk.vue')
    assert.match(kiosk, /previewCheckIn/)
    assert.match(kiosk, /preview: true/)
    assert.match(kiosk, /previewChecked/)
    assert.match(kiosk, /previewAlready && previewAccommodation === true/)
    assert.match(kiosk, /type Stage = 'idle' \| 'lookup' \| 'confirm'/)
  })

  it('staff check-in links the selected session and return check filters to session attendance', () => {
    const page = read('apps/web/pages/events/[id].vue')
    assert.match(
      page,
      /checkinSession\.value !== 'arrival' \? \{ session_id: checkinSession\.value \}/,
    )
    const checkouts = read('apps/web/server/api/events/[id]/checkouts.get.ts')
    assert.match(checkouts, /attendance_records/)
    assert.match(checkouts, /sessionAttendanceKnown/)
    assert.match(checkouts, /sessionPeople/)
    const schedule = read('apps/web/components/ScheduleBuilder.vue')
    assert.match(schedule, /newSession\.requires_checkout/)
    assert.match(schedule, /Outdoor \/ off-site — track return check-out/)
  })
})
