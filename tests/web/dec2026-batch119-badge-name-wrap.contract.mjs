/**
 * AFC-1476 Dec 2026 batch 119 contract:
 * - Badge names wrap inside the available name block and, when the template
 *   places the name inside the QR band, the rendered name/detail block starts
 *   to the right of the QR code instead of printing over it.
 * - Mirrored in both the browser BadgeLayout component and the TSPL print
 *   agent so test prints and queue badges agree.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { buildTspl } from '../../scripts/print-agent.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

function nameLines(tspl) {
  return [...tspl.matchAll(/^TEXT (\d+),(\d+),"ROMAN\.TTF",0,\d+,\d+,"([^"]*)"/gm)].map(
    (match) => ({
      x: Number(match[1]),
      y: Number(match[2]),
      text: match[3],
    }),
  )
}

describe('badge name wrapping clears the QR code', () => {
  const job = {
    id: 'job-wrap',
    ticket_code: 'YSTC26-FE5E7E',
    participant_name: 'Oluwatobi Owolabi',
    event_name: 'Youth Summit',
    branch_name: 'Ikeja',
    team_name: 'Gold',
    category_name: 'Youth',
    room_code: 'A1',
    room_name: 'Flat A1',
  }
  const productionLayout = {
    label_width_mm: 60,
    label_height_mm: 40,
    qr_x_mm: 2,
    qr_y_mm: 2,
    qr_cell: 10,
    name_x_mm: 22,
    name_y_mm: 7,
    name_font: '3',
    name_font_family: 'serif',
    name_bold: true,
    show_event: false,
    show_name: true,
    show_qr: true,
    show_code: false,
    show_branch: false,
    show_team: false,
    show_category: false,
    show_room: false,
  }

  it('TSPL wraps a long name onto multiple lines right of the QR band', () => {
    const tspl = buildTspl(job, productionLayout)
    const lines = nameLines(tspl)
    assert.deepEqual(
      lines.map((line) => line.text),
      ['Oluwatobi', 'Owolabi'],
    )
    assert.ok(lines[0].x >= 280, `name starts at ${lines[0].x} dots, expected >= 280`)
    assert.ok(lines[1].y > lines[0].y, 'wrapped lines advance vertically')
    assert.ok(
      lines.every((line) => line.x >= 280),
      'all wrapped name lines stay right of the QR box',
    )
  })

  it('TSPL splits overlong unbroken names inside the narrowed name block', () => {
    const tspl = buildTspl(
      { ...job, participant_name: 'Oluwadarasimi' },
      productionLayout,
    )
    const lines = nameLines(tspl)
    assert.ok(lines.length >= 2)
    assert.equal(
      lines.map((line) => line.text).join(''),
      'Oluwadarasimi',
      'overlong word wraps without dropping characters',
    )
    assert.ok(lines.every((line) => line.x >= 280))
  })

  it('TSPL keeps a name placed below the QR at its configured x', () => {
    const tspl = buildTspl(job, {
      ...productionLayout,
      name_x_mm: 22,
      name_y_mm: 35,
    })
    const lines = nameLines(tspl)
    assert.ok((lines[0]?.x ?? Infinity) < 280, 'below-QR name keeps its x')
  })

  it('browser badge layout uses the same QR-avoiding wrapped name box', () => {
    const src = read('apps/web/components/BadgeLayout.vue')
    assert.match(src, /const nameBox = computed\(\(\) =>/)
    assert.match(src, /const qrRight = qrX \+ qrSizeMm\.value/)
    assert.match(src, /const qrBottom = qrY \+ qrSizeMm\.value/)
    assert.match(
      src,
      /props\.showQr && props\.ticketCode && nameY < qrBottom && configuredX < qrRight \+ 1/,
    )
    assert.match(src, /left: `\$\{nameBox\.value\.x\}mm`/)
    assert.match(src, /width: `\$\{nameBox\.value\.width\}mm`/)
    assert.match(src, /overflow-wrap: anywhere/)
  })

  it('TSPL agent mirrors the QR-avoiding name box', () => {
    const src = read('scripts/print-agent.mjs')
    assert.match(
      src,
      /const configuredNameX = Math\.max\(0, Number\(cfg\.name_x_mm\) \|\| 0\)/,
    )
    assert.match(src, /const qrRight = qrX \+ qrSizeMm/)
    assert.match(src, /const qrBottom = qrY \+ qrSizeMm/)
    assert.match(
      src,
      /cfg\.show_qr !== false && ticket && nameY < qrBottom && configuredNameX < qrRight \+ 1/,
    )
    assert.match(src, /const nameWidth = Math\.max\(8, widthMm - nameX - 1\.5\)/)
    assert.match(src, /maxLines: 3/)
  })
})
