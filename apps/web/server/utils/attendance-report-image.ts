import { Resvg } from '@resvg/resvg-js'
import {
  ATTENDANCE_SUMMARY_SERVICE_DEFS,
  type AttendanceBranchReport,
  type AttendanceSummaryReport,
  type AttendanceSummaryService,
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

const REPORT_PAGE_WIDTH = 1044
const REPORT_PAGE_HEIGHT = 1884
const REPORT_FONT = 'Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif'

interface BranchLayout {
  width: number
  rowHeight: number
  fontSize: number
  gap: number
}

interface BlockResult {
  svg: string
  height: number
}

function numericColumns(width: number, labelRatio: number) {
  const label = Math.round(width * labelRatio)
  const value = Math.floor((width - label) / 3)
  const last = width - label - value * 2
  return [
    { width: label, align: 'left' as const },
    { width: value, align: 'right' as const },
    { width: value, align: 'right' as const },
    { width: last, align: 'right' as const },
  ]
}

function serviceTableRows(service: AttendanceSummaryService) {
  const rows: Array<{ cells: string[]; bold?: boolean }> = [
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
  const male = service.rows.reduce((sum, row) => sum + (row.male ?? 0), 0)
  const female = service.rows.reduce((sum, row) => sum + (row.female ?? 0), 0)
  rows.push({
    bold: true,
    cells: ['Total', num(male), num(female), num(service.total)],
  })
  return rows
}

function serviceDetailLines(service: AttendanceSummaryService): string[] {
  const lines: string[] = []
  if (service.preacherName || service.sermonTopic) {
    lines.push(
      [
        service.preacherName ? `Preacher: ${service.preacherName}` : '',
        service.sermonTopic ? `Topic: ${service.sermonTopic}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    )
  }
  if (service.lessonNumber || service.lessonTitle) {
    lines.push(
      [
        service.lessonNumber ? `Lesson: ${service.lessonNumber}` : '',
        service.lessonTitle ? `Title: ${service.lessonTitle}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    )
  }
  return lines
}

function serviceBlockSvg(
  service: AttendanceSummaryService,
  layout: BranchLayout,
): BlockResult {
  const parts: string[] = []
  let y = 0
  parts.push(
    `<text x="${layout.width / 2}" y="20" text-anchor="middle" font-family="${REPORT_FONT}" font-size="18" font-weight="700" fill="#111">${esc(service.label.toUpperCase())}</text>`,
  )
  y += 30
  for (const line of serviceDetailLines(service)) {
    parts.push(
      `<text x="8" y="${y + 16}" font-family="${REPORT_FONT}" font-size="15" fill="#333">${esc(line)}</text>`,
    )
    y += 22
  }
  if (!service.held) {
    parts.push(
      `<text x="8" y="${y + 18}" font-family="${REPORT_FONT}" font-size="16" fill="#555">Not held this Sunday.</text>`,
    )
    return { svg: parts.join(''), height: y + 30 }
  }
  const table = tableRowsSvg(
    0,
    y,
    numericColumns(layout.width, 0.49),
    serviceTableRows(service),
    { rowHeight: layout.rowHeight, fontSize: layout.fontSize, header: true },
  )
  parts.push(table.svg)
  return { svg: parts.join(''), height: y + table.height }
}

function blessingBlockSvg(
  branch: AttendanceBranchReport,
  layout: BranchLayout,
): BlockResult {
  const parts: string[] = []
  let y = 0
  parts.push(
    `<text x="${layout.width / 2}" y="20" text-anchor="middle" font-family="${REPORT_FONT}" font-size="18" font-weight="700" fill="#111">RECORD OF BLESSINGS</text>`,
  )
  y += 30
  const b = branch.blessingsBreakdown
  const col = Math.floor(layout.width / 7)
  const last = layout.width - col * 6
  const bTable = tableRowsSvg(
    0,
    y,
    [
      ...Array.from({ length: 6 }, () => ({ width: col, align: 'center' as const })),
      { width: last, align: 'center' as const },
    ],
    [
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
    ],
    { rowHeight: layout.rowHeight, fontSize: layout.fontSize, header: true },
  )
  parts.push(bTable.svg)
  y += bTable.height + 14
  const half = Math.floor(layout.width / 2)
  const counts = tableRowsSvg(
    0,
    y,
    [
      { width: half, align: 'center' },
      { width: layout.width - half, align: 'center' },
    ],
    [
      { cells: ['Newcomers', 'Child dedications'] },
      { cells: [num(branch.newcomers), num(branch.childDedications)], bold: true },
    ],
    { rowHeight: layout.rowHeight, fontSize: layout.fontSize, header: true },
  )
  parts.push(counts.svg)
  return { svg: parts.join(''), height: y + counts.height }
}

function branchBodySvg(
  report: AttendanceSummaryReport,
  branch: AttendanceBranchReport,
  layout: BranchLayout,
): BlockResult {
  const parts: string[] = []
  let y = 0
  for (const service of branch.services) {
    const block = serviceBlockSvg(service, layout)
    parts.push(`<g transform="translate(0,${y})">${block.svg}</g>`)
    y += block.height + layout.gap
  }
  if (branch.bibleStudyServices.length > 0) {
    parts.push(
      `<text x="${layout.width / 2}" y="${y + 22}" text-anchor="middle" font-family="${REPORT_FONT}" font-size="18" font-weight="700" fill="#111">${esc(`BIBLE STUDY — ${prettyDate(report.previousWednesday)}`)}</text>`,
    )
    y += 34
    for (const service of branch.bibleStudyServices) {
      const block = serviceBlockSvg(service, layout)
      parts.push(`<g transform="translate(0,${y})">${block.svg}</g>`)
      y += block.height + 12
    }
    y += layout.gap
  }
  const blessings = blessingBlockSvg(branch, layout)
  parts.push(`<g transform="translate(0,${y})">${blessings.svg}</g>`)
  y += blessings.height
  return { svg: parts.join(''), height: y }
}

function branchLayout(branch: AttendanceBranchReport): BranchLayout {
  const tableRows = branch.services.reduce(
    (sum, service) => sum + (service.held ? service.rows.length + 2 : 0),
    0,
  )
  const bibleRows = branch.bibleStudyServices.reduce(
    (sum, service) => sum + service.rows.length + 2,
    0,
  )
  const rowCount = Math.max(1, tableRows + bibleRows + 4)
  const fixed =
    120 + branch.services.length * 34 + branch.bibleStudyServices.length * 34 + 80
  const rowHeight = Math.max(
    26,
    Math.min(72, Math.floor((REPORT_PAGE_HEIGHT - fixed) / rowCount)),
  )
  return {
    width: REPORT_PAGE_WIDTH,
    rowHeight,
    fontSize: Math.max(14, Math.min(21, Math.round(rowHeight * 0.38))),
    gap: 18,
  }
}

function fitBranchBody(
  report: AttendanceSummaryReport,
  branch: AttendanceBranchReport,
  layout: BranchLayout,
): BlockResult {
  const target = REPORT_PAGE_HEIGHT - 86
  let current = { ...layout }
  let body = branchBodySvg(report, branch, current)
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const delta = target - body.height
    if (Math.abs(delta) <= 12) break
    if (delta < 0) {
      const ratio = target / body.height
      current = {
        ...current,
        rowHeight: Math.max(24, Math.floor(current.rowHeight * ratio)),
        fontSize: Math.max(
          13,
          Math.min(current.fontSize, Math.round(current.rowHeight * 0.38)),
        ),
        gap: Math.max(10, Math.floor(current.gap * ratio)),
      }
    } else {
      const slots = Math.max(1, branch.services.length + 3)
      current = { ...current, gap: current.gap + Math.floor(delta / slots) }
      if (current.gap > 64) {
        current.rowHeight = Math.min(96, current.rowHeight + 6)
        current.fontSize = Math.min(24, Math.round(current.rowHeight * 0.38))
        current.gap = 36
      }
    }
    body = branchBodySvg(report, branch, current)
  }
  return body
}

function branchSvg(
  report: AttendanceSummaryReport,
  branch: AttendanceBranchReport,
): string {
  const width = REPORT_PAGE_WIDTH
  const parts: string[] = [
    `<text x="${width / 2}" y="34" text-anchor="middle" font-family="${REPORT_FONT}" font-size="22" font-weight="700" fill="#111">${esc(`APOSTOLIC FAITH CHURCH, ${branch.branchName.toUpperCase()} — SUNDAY ATTENDANCE AND OTHER RECORDS`)}</text>`,
    `<text x="${width / 2}" y="64" text-anchor="middle" font-family="${REPORT_FONT}" font-size="16" fill="#222">${esc(`Sunday ${prettyDate(report.date)} · ${branch.zoneName} Zone · ${branch.areaName}`)}</text>`,
  ]
  if (!branch.hasSheet) {
    parts.push(
      `<text x="${width / 2}" y="132" text-anchor="middle" font-family="${REPORT_FONT}" font-size="18" fill="#555">No Sunday attendance sheet recorded for this branch.</text>`,
    )
    return wrapSvg(width, REPORT_PAGE_HEIGHT, parts.join(''))
  }
  const body = fitBranchBody(report, branch, branchLayout(branch))
  parts.push(`<g transform="translate(0,86)">${body.svg}</g>`)
  return wrapSvg(width, Math.max(REPORT_PAGE_HEIGHT, body.height + 86), parts.join(''))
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
  if (svg.includes(`width="${REPORT_IMAGE_WIDTH}" height=`)) return svg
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
