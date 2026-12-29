import { Resvg } from '@resvg/resvg-js'
import {
  ATTENDANCE_SUMMARY_SERVICE_DEFS,
  type AttendanceBranchReport,
  type AttendanceSummaryReport,
  type AttendanceTotals,
} from './attendance-summary'

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function prettyDate(value: string): string {
  const d = new Date(`${value}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function num(value: number | null | undefined): string {
  if (value == null) return '—'
  return Number(value).toLocaleString('en-US')
}

function tableRowsSvg(
  x: number,
  y: number,
  columns: Array<{ width: number; align?: 'left' | 'right' | 'center' }>,
  rows: Array<{ cells: string[]; bold?: boolean; dim?: boolean }>,
  options: { rowHeight?: number; fontSize?: number; header?: boolean } = {},
): { svg: string; height: number } {
  const rowHeight = options.rowHeight ?? 28
  const fontSize = options.fontSize ?? 14
  const totalWidth = columns.reduce((sum, col) => sum + col.width, 0)
  const parts: string[] = []
  const height = rows.length * rowHeight
  rows.forEach((row, rowIndex) => {
    const ry = y + rowIndex * rowHeight
    const isHeader = options.header === true && rowIndex === 0
    parts.push(
      `<rect x="${x}" y="${ry}" width="${totalWidth}" height="${rowHeight}" fill="${isHeader ? '#ececec' : '#ffffff'}" stroke="#111111" stroke-width="1"/>`,
    )
    let cx = x
    columns.forEach((col, colIndex) => {
      parts.push(
        `<line x1="${cx}" y1="${ry}" x2="${cx}" y2="${ry + rowHeight}" stroke="#111111" stroke-width="1"/>`,
      )
      const align = col.align ?? 'left'
      const anchor = align === 'right' ? 'end' : align === 'center' ? 'middle' : 'start'
      const tx =
        align === 'right'
          ? cx + col.width - 8
          : align === 'center'
            ? cx + col.width / 2
            : cx + 8
      const weight = row.bold || isHeader ? '700' : '400'
      const fill = row.dim ? '#666666' : '#111111'
      parts.push(
        `<text x="${tx}" y="${ry + rowHeight / 2 + fontSize * 0.35}" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(row.cells[colIndex] ?? '')}</text>`,
      )
      cx += col.width
    })
    parts.push(
      `<line x1="${cx}" y1="${ry}" x2="${cx}" y2="${ry + rowHeight}" stroke="#111111" stroke-width="1"/>`,
    )
  })
  parts.push(
    `<line x1="${x}" y1="${y + height}" x2="${x + totalWidth}" y2="${y + height}" stroke="#111111" stroke-width="1"/>`,
  )
  return { svg: parts.join(''), height }
}

function wrapSvg(width: number, height: number, body: string): string {
  const pad = 18
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width + pad * 2}" height="${height + pad * 2}" viewBox="0 0 ${width + pad * 2} ${height + pad * 2}">
<rect x="0" y="0" width="${width + pad * 2}" height="${height + pad * 2}" fill="#ffffff"/>
<rect x="${pad}" y="${pad}" width="${width}" height="${height}" fill="#ffffff" stroke="#111111" stroke-width="2"/>
<g transform="translate(${pad},${pad})">${body}</g>
</svg>`
}

function branchSvg(
  report: AttendanceSummaryReport,
  branch: AttendanceBranchReport,
): string {
  const width = 1180
  const parts: string[] = []
  let y = 82
  parts.push(`<rect x="0" y="0" width="${width}" height="12" fill="#ffffff"/>`)
  parts.push(
    `<text x="${width / 2}" y="32" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="21" font-weight="700" fill="#111">${esc(`APOSTOLIC FAITH CHURCH, ${branch.branchName.toUpperCase()} — SUNDAY ATTENDANCE AND OTHER RECORDS`)}</text>`,
  )
  parts.push(
    `<text x="${width / 2}" y="60" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="15" fill="#222">${esc(`Sunday ${prettyDate(report.date)} · ${branch.zoneName} Zone · ${branch.areaName}`)}</text>`,
  )
  if (!branch.hasSheet) {
    parts.push(
      `<text x="${width / 2}" y="${y + 28}" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="17" fill="#555">No Sunday attendance sheet recorded for this branch.</text>`,
    )
    return wrapSvg(width, y + 70, parts.join(''))
  }
  const serviceWidths = [400, 240, 240, 300]
  for (const service of branch.services) {
    parts.push(
      `<text x="${width / 2}" y="${y + 20}" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="15" font-weight="700" fill="#111">${esc(service.label.toUpperCase())}</text>`,
    )
    y += 28
    if (service.preacherName || service.sermonTopic) {
      const details = [
        service.preacherName ? `Preacher: ${service.preacherName}` : '',
        service.sermonTopic ? `Topic: ${service.sermonTopic}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
      parts.push(
        `<text x="10" y="${y + 17}" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="13" fill="#333">${esc(details)}</text>`,
      )
      y += 24
    }
    if (service.lessonNumber || service.lessonTitle) {
      const details = [
        service.lessonNumber ? `Lesson: ${service.lessonNumber}` : '',
        service.lessonTitle ? `Title: ${service.lessonTitle}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
      parts.push(
        `<text x="10" y="${y + 17}" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="13" fill="#333">${esc(details)}</text>`,
      )
      y += 24
    }
    if (!service.held) {
      parts.push(
        `<text x="10" y="${y + 18}" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="14" fill="#555">Not held this Sunday.</text>`,
      )
      y += 30
      continue
    }
    const rows: Array<{ cells: string[]; bold?: boolean; dim?: boolean }> = [
      { cells: ['Group', 'Male', 'Female', 'Total'] },
      ...service.rows.map((row) => ({
        cells: [
          row.label,
          num(row.male),
          num(row.female),
          num(row.total ?? (row.male ?? 0) + (row.female ?? 0)),
        ],
      })),
    ]
    const maleTotal = service.rows.reduce((sum, r) => sum + (r.male ?? 0), 0)
    const femaleTotal = service.rows.reduce((sum, r) => sum + (r.female ?? 0), 0)
    rows.push({
      bold: true,
      cells: ['Total', num(maleTotal), num(femaleTotal), num(service.total)],
    })
    const table = tableRowsSvg(
      0,
      y,
      [
        { width: serviceWidths[0]!, align: 'left' },
        { width: serviceWidths[1]!, align: 'left' },
        { width: serviceWidths[2]!, align: 'left' },
        { width: serviceWidths[3]!, align: 'left' },
      ],
      rows,
      { rowHeight: 26, fontSize: 14, header: true },
    )
    // rewrite first row header label from Group? we insert rows already with header; okay
    parts.push(table.svg)
    y += table.height + 12
  }
  if (branch.bibleStudyServices.length > 0) {
    parts.push(
      `<text x="${width / 2}" y="${y + 20}" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="15" font-weight="700" fill="#111">${esc(`BIBLE STUDY — ${prettyDate(report.previousWednesday)}`)}</text>`,
    )
    y += 28
    for (const svc of branch.bibleStudyServices) {
      parts.push(
        `<text x="${width / 2}" y="${y + 18}" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="14" font-weight="700" fill="#111">${esc(svc.label.toUpperCase())}</text>`,
      )
      y += 26
      const rows = [
        { cells: ['Group', 'Male', 'Female', 'Total'] },
        ...svc.rows.map((row) => ({
          cells: [
            row.label,
            num(row.male),
            num(row.female),
            num(row.total ?? (row.male ?? 0) + (row.female ?? 0)),
          ],
        })),
      ]
      const table = tableRowsSvg(
        0,
        y,
        [
          { width: 400, align: 'left' },
          { width: 240, align: 'left' },
          { width: 240, align: 'left' },
          { width: 300, align: 'left' },
        ],
        rows,
        { rowHeight: 25, fontSize: 14, header: true },
      )
      parts.push(table.svg)
      y += table.height + 8
    }
    y += 4
  }
  // Blessings
  parts.push(
    `<text x="${width / 2}" y="${y + 20}" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="15" font-weight="700" fill="#111">RECORD OF BLESSINGS</text>`,
  )
  y += 28
  const b = branch.blessingsBreakdown
  const bRows: Array<{ cells: string[]; bold?: boolean }> = [
    {
      cells: [
        'Salvation',
        'Sanctification',
        'B.O.H',
        'Healing',
        'Re-anointing',
        'Others',
        'Total',
      ],
    },
    {
      cells: [
        num(b.salvation),
        num(b.sanctification),
        num(b.baptism_holy_ghost),
        num(b.healing),
        num(b.reanointing),
        num(b.other_count),
        num(branch.blessings),
      ],
      bold: true,
    },
  ]
  const bTable = tableRowsSvg(
    0,
    y,
    [
      { width: 170, align: 'left' },
      { width: 170, align: 'left' },
      { width: 170, align: 'left' },
      { width: 170, align: 'left' },
      { width: 170, align: 'left' },
      { width: 170, align: 'left' },
      { width: 150, align: 'left' },
    ],
    bRows,
    { rowHeight: 27, fontSize: 14, header: true },
  )
  parts.push(bTable.svg)
  y += bTable.height + 12
  const counts = tableRowsSvg(
    0,
    y,
    [
      { width: 590, align: 'left' },
      { width: 590, align: 'left' },
    ],
    [
      { cells: ['Newcomers', 'Child dedications'] },
      { cells: [num(branch.newcomers), num(branch.childDedications)], bold: true },
    ],
    { rowHeight: 28, fontSize: 14, header: true },
  )
  parts.push(counts.svg)
  y += counts.height
  return wrapSvg(width, y + 4, parts.join(''))
}

function summaryColumns(
  includeZone: boolean,
): Array<{ width: number; align?: 'left' | 'right' | 'center'; label: string }> {
  const cols: Array<{
    width: number
    align?: 'left' | 'right' | 'center'
    label: string
  }> = [
    {
      width: includeZone ? 170 : 175,
      align: 'left',
      label: includeZone ? 'Zone' : 'Branch',
    },
    { width: 85, align: 'center', label: includeZone ? 'Branches' : 'Prayer Rm' },
    { width: 85, align: 'center', label: includeZone ? 'Prayer Rm' : 'Adult SS' },
    { width: 85, align: 'center', label: includeZone ? 'Adult SS' : 'Elem SS' },
    { width: 85, align: 'center', label: includeZone ? 'Elem SS' : 'Elem Svc' },
    { width: 95, align: 'center', label: includeZone ? 'Elem Svc' : 'Devotional' },
    { width: 100, align: 'center', label: includeZone ? 'Devotional' : 'Youth' },
    { width: 80, align: 'center', label: includeZone ? 'Youth' : 'Revival' },
    { width: 78, align: 'center', label: includeZone ? 'Revival' : 'Bible St.' },
    { width: 90, align: 'center', label: includeZone ? 'Bible St.' : 'Total' },
    { width: 80, align: 'center', label: includeZone ? 'Total' : 'Blessings' },
    { width: 80, align: 'center', label: includeZone ? 'Blessings' : 'Newcomers' },
    { width: 90, align: 'center', label: includeZone ? 'Newcomers' : 'Child Ded.' },
    {
      width: includeZone ? 95 : 0,
      align: 'center',
      label: includeZone ? 'Child Ded.' : '',
    },
  ]
  return cols.filter((col) => col.width > 0)
}

function totalsCells(totals: AttendanceTotals, includeBranchCount: boolean): string[] {
  return [
    ...(includeBranchCount ? [`${num(totals.recorded)}/${num(totals.branches)}`] : []),
    num(totals.prayer_room),
    num(totals.sunday_school),
    num(totals.elementary),
    num(totals.devotional_children),
    num(totals.devotional_adults),
    num(totals.youth),
    num(totals.revival),
    num(totals.bibleStudyTotal),
    num(totals.totalAttendance),
    num(totals.blessings),
    num(totals.newcomers),
    num(totals.childDedications),
  ]
}

function zoneSvg(
  report: AttendanceSummaryReport,
  zone: AttendanceSummaryReport['zones'][number],
): string {
  const width = 1600
  const parts: string[] = []
  const title = `APOSTOLIC FAITH CHURCH, ${zone.zoneName.toUpperCase()} — ZONE SUNDAY ATTENDANCE SUMMARY`
  parts.push(
    `<text x="${width / 2}" y="32" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="21" font-weight="700" fill="#111">${esc(title)}</text>`,
  )
  parts.push(
    `<text x="${width / 2}" y="60" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="15" fill="#222">${esc(`Sunday ${prettyDate(report.date)} · ${zone.areaName} Area`)}</text>`,
  )
  let y = 82
  const cols = summaryColumns(false)
  const totalWidth = cols.reduce((sum, c) => sum + c.width, 0)
  const scale = width / totalWidth
  const scaledCols = cols.map((c) => ({
    width: Math.round(c.width * scale),
    align: c.align,
  }))
  const rows: Array<{ cells: string[]; bold?: boolean; dim?: boolean }> = [
    { cells: cols.map((c) => c.label) },
    ...zone.branches.map((branch) => ({
      dim: !branch.hasSheet,
      cells: [
        branch.branchName,
        ...ATTENDANCE_SUMMARY_SERVICE_DEFS.map((def) =>
          branch.hasSheet ? num(branch.serviceTotals[def.key] ?? 0) : '—',
        ),
        branch.hasSheet ? num(branch.bibleStudyTotal) : '—',
        branch.hasSheet ? num(branch.totalAttendance) : '—',
        branch.hasSheet ? num(branch.blessings) : '—',
        branch.hasSheet ? num(branch.newcomers) : '—',
        branch.hasSheet ? num(branch.childDedications) : '—',
      ],
    })),
    {
      bold: true,
      cells: ['ZONE TOTAL', ...totalsCells(zone.totals, false)],
    },
  ]
  const table = tableRowsSvg(0, y, scaledCols, rows, {
    rowHeight: 27,
    fontSize: 12,
    header: true,
  })
  parts.push(table.svg)
  y += table.height
  parts.push(
    `<text x="${width / 2}" y="${y + 24}" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="12" fill="#555">${esc(`${zone.recordedCount} of ${zone.branchCount} branches recorded · generated ${new Date().toISOString().slice(0, 10)}`)}</text>`,
  )
  return wrapSvg(width, y + 36, parts.join(''))
}

function areaSvg(report: AttendanceSummaryReport, areaName: string): string {
  const width = 1600
  const parts: string[] = []
  const title = `APOSTOLIC FAITH CHURCH, ${areaName.toUpperCase()} — AREA SUNDAY ATTENDANCE SUMMARY`
  parts.push(
    `<text x="${width / 2}" y="32" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="21" font-weight="700" fill="#111">${esc(title)}</text>`,
  )
  parts.push(
    `<text x="${width / 2}" y="60" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="15" fill="#222">${esc(`Sunday ${prettyDate(report.date)}`)}</text>`,
  )
  let y = 82
  // area has one extra Branch count column compared to zone; zone columns include Branch count first.
  const baseCols = summaryColumns(true)
  const totalWidth = baseCols.reduce((sum, c) => sum + c.width, 0)
  const scale = width / totalWidth
  const cols = baseCols.map((c) => ({
    ...c,
    width: Math.round(c.width * scale),
  }))
  const rows: Array<{ cells: string[]; bold?: boolean }> = [
    { cells: cols.map((c) => c.label) },
    ...report.zones.map((zone) => ({
      cells: [
        zone.zoneName,
        `${num(zone.recordedCount)}/${num(zone.branchCount)}`,
        ...totalsCells(zone.totals, false),
      ],
    })),
    {
      bold: true,
      cells: ['AREA TOTAL', ...totalsCells(report.totals, true)],
    },
  ]
  const table = tableRowsSvg(0, y, cols, rows, {
    rowHeight: 28,
    fontSize: 12,
    header: true,
  })
  parts.push(table.svg)
  y += table.height
  parts.push(
    `<text x="${width / 2}" y="${y + 24}" text-anchor="middle" font-family="Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif" font-size="12" fill="#555">${esc(`${report.totals.recorded} of ${report.totals.branches} branches recorded · generated ${new Date().toISOString().slice(0, 10)}`)}</text>`,
  )
  return wrapSvg(width, y + 36, parts.join(''))
}

export function attendanceBranchSvg(
  report: AttendanceSummaryReport,
  branch: AttendanceBranchReport,
): string {
  return branchSvg(report, branch)
}

export function attendanceZoneSvg(
  report: AttendanceSummaryReport,
  zoneId?: string,
): string {
  const zone = report.zones.find((row) => row.zoneId === zoneId) ?? report.zones[0]
  if (!zone) return areaSvg(report, report.scopeName)
  return zoneSvg(report, zone)
}

export function attendanceAreaSvg(
  report: AttendanceSummaryReport,
  areaName?: string,
): string {
  return areaSvg(report, areaName ?? report.scopeName)
}

/** Portrait report page: 1080 x 1920 (the portrait equivalent of 1920 x 1080). */
export const REPORT_IMAGE_WIDTH = 1080
export const REPORT_IMAGE_HEIGHT = 1920

function portraitReportSvg(svg: string): string {
  const match = svg.match(/^\s*<svg[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>\s*$/)
  if (!match) return svg
  const [, viewBox, content] = match
  const inset = 16
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${REPORT_IMAGE_WIDTH}" height="${REPORT_IMAGE_HEIGHT}" viewBox="0 0 ${REPORT_IMAGE_WIDTH} ${REPORT_IMAGE_HEIGHT}">
<rect x="0" y="0" width="${REPORT_IMAGE_WIDTH}" height="${REPORT_IMAGE_HEIGHT}" fill="#ffffff"/>
<svg x="${inset}" y="${inset}" width="${REPORT_IMAGE_WIDTH - inset * 2}" height="${REPORT_IMAGE_HEIGHT - inset * 2}" viewBox="${viewBox}" preserveAspectRatio="xMidYMin meet">${content}</svg>
</svg>`
}

export function svgToPng(svg: string): Buffer {
  const resvg = new Resvg(portraitReportSvg(svg), {
    fitTo: { mode: 'width', value: REPORT_IMAGE_WIDTH },
    font: { loadSystemFonts: true, defaultFontFamily: 'Liberation Sans' },
  })
  return Buffer.from(resvg.render().asPng())
}
