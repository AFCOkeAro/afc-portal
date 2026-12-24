import { inflateRawSync } from 'node:zlib'

/**
 * Minimal XLSX reader/writer (no runtime dependency).
 *
 * The People template needs a real workbook: a branch-code dropdown, enum
 * dropdowns and date cells. ExcelJS dragged a conditional-export package that
 * Nitro copied incompletely, so this file writes the OOXML directly and reads
 * uploads with Node's built-in inflate. It covers the template we generate and
 * normal Excel saves; it is not a general spreadsheet engine.
 */

export interface XlsxValidation {
  sqref: string
  type: 'list' | 'date' | 'whole' | 'decimal'
  operator?:
    | 'between'
    | 'notBetween'
    | 'equal'
    | 'notEqual'
    | 'greaterThan'
    | 'lessThan'
    | 'greaterThanOrEqual'
    | 'lessThanOrEqual'
  formula1: string
  formula2?: string
  allowBlank?: boolean
  errorTitle?: string
  error?: string
  promptTitle?: string
  prompt?: string
}

export type XlsxBorderStyle = 'thin' | 'medium' | 'thick' | 'double' | 'dashed' | 'dotted'

export interface XlsxBorderSide {
  style?: XlsxBorderStyle
  color?: string
}

export interface XlsxStyle {
  font?: {
    name?: string
    size?: number
    bold?: boolean
    italic?: boolean
    color?: string
  }
  /** Solid fill colour as RRGGBB or AARRGGBB. */
  fill?: string | null
  border?: {
    left?: XlsxBorderSide
    right?: XlsxBorderSide
    top?: XlsxBorderSide
    bottom?: XlsxBorderSide
  }
  alignment?: {
    horizontal?: 'left' | 'center' | 'right' | 'justify'
    vertical?: 'top' | 'center' | 'bottom'
    wrapText?: boolean
  }
  numFmt?: string
}

export interface XlsxCellObject {
  value?: string | number | null
  formula?: string
  bold?: boolean
  style?: XlsxStyle
}

export type XlsxCellValue = string | number | null | undefined | XlsxCellObject

export interface XlsxSheet {
  name: string
  header?: string[]
  rows?: string[][]
  /** Full sheet matrix (row 1 first) used by finance workbook exports. */
  matrix?: XlsxCellValue[][]
  hidden?: boolean
  validations?: XlsxValidation[]
  /** 1-based column indexes rendered with the date format. */
  dateColumns?: number[]
  /** 1-based column indexes painted as required headers. */
  requiredColumns?: number[]
  widths?: Record<number, number>
  /** A1 ranges to merge, e.g. A1:K1. */
  merges?: string[]
  /** Explicit row heights in points keyed by 1-based row number. */
  rowHeights?: Record<number, number>
  defaultRowHeight?: number
  /** Top-left cell of the frozen pane, e.g. D1. */
  freezePane?: string
  showGridLines?: boolean
  /** RRGGBB or AARRGGBB tab colour. */
  tabColor?: string
  /** A1 range, e.g. A1:F127. */
  printArea?: string
  orientation?: 'portrait' | 'landscape'
  paperSize?: number
  centerHorizontally?: boolean
  margins?: {
    left?: number
    right?: number
    top?: number
    bottom?: number
    header?: number
    footer?: number
  }
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function columnLetter(index: number): string {
  let value = index
  let result = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    result = String.fromCharCode(65 + remainder) + result
    value = Math.floor((value - 1) / 26)
  }
  return result
}

function columnIndex(letters: string): number {
  let value = 0
  for (const char of letters.toUpperCase()) {
    value = value * 26 + (char.charCodeAt(0) - 64)
  }
  return value
}

// ---------------------------------------------------------------------------
// ZIP writer (stored entries: XLSX files are small, so no compression).
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(date: Date): { time: number; date: number } {
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  const day =
    ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { time, date: day }
}

export function writeZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const now = dosDateTime(new Date())
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const crc = crc32(file.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(now.time, 10)
    local.writeUInt16LE(now.date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(file.data.length, 18)
    local.writeUInt32LE(file.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, name, file.data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(now.time, 12)
    central.writeUInt16LE(now.date, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(file.data.length, 20)
    central.writeUInt32LE(file.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += local.length + name.length + file.data.length
  }
  const centralBuffer = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralBuffer.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...locals, centralBuffer, end])
}

// ---------------------------------------------------------------------------
// ZIP reader (stored + deflate).
// ---------------------------------------------------------------------------

export function unzip(buffer: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  let eocd = -1
  for (
    let index = buffer.length - 22;
    index >= 0 && index > buffer.length - 65558;
    index -= 1
  ) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocd = index
      break
    }
  }
  if (eocd < 0) throw new Error('not a zip file')
  const count = buffer.readUInt16LE(eocd + 10)
  let cursor = buffer.readUInt32LE(eocd + 16)
  for (let entry = 0; entry < count; entry += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) break
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8')
    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const raw = buffer.subarray(dataStart, dataStart + compressedSize)
    files.set(name, method === 8 ? inflateRawSync(raw) : Buffer.from(raw))
    cursor += 46 + nameLength + extraLength + commentLength
  }
  return files
}

function normaliseColor(value: string | undefined): string | undefined {
  if (!value) return undefined
  const raw = value.replace(/^#/, '').toUpperCase()
  if (/^[0-9A-F]{6}$/.test(raw)) return `FF${raw}`
  if (/^[0-9A-F]{8}$/.test(raw)) return raw
  return undefined
}

function borderSide(tag: string, side: XlsxBorderSide | undefined): string {
  if (!side || !side.style) return `<${tag}/>`
  const color = normaliseColor(side.color) ?? 'FF000000'
  return `<${tag} style="${side.style}"><color rgb="${color}"/></${tag}>`
}

interface StyleXf {
  numFmtId: number
  fontId: number
  fillId: number
  borderId: number
  alignment?: XlsxStyle['alignment']
}

class StyleRegistry {
  readonly numFmts: Array<{ id: number; formatCode: string }> = [
    { id: 164, formatCode: 'yyyy-mm-dd' },
  ]

  private readonly numFmtIds = new Map<string, number>([['yyyy-mm-dd', 164]])

  private nextNumFmtId = 165

  readonly fonts: Array<{
    name: string
    size: number
    bold?: boolean
    italic?: boolean
    color?: string
  }> = [
    { name: 'Calibri', size: 11 },
    { name: 'Calibri', size: 11, bold: true, color: 'FFFFFFFF' },
    { name: 'Calibri', size: 11, bold: true },
  ]

  private readonly fontIds = new Map<string, number>()

  readonly fills: Array<string | null> = [null, 'gray125', 'FF9A3412']
  private readonly fillIds = new Map<string, number>([['FF9A3412', 2]])

  readonly borders: Array<NonNullable<XlsxStyle['border']>> = [{}]
  private readonly borderIds = new Map<string, number>()
  readonly xfs: StyleXf[] = [
    { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0 },
    { numFmtId: 0, fontId: 1, fillId: 2, borderId: 0 },
    { numFmtId: 164, fontId: 0, fillId: 0, borderId: 0 },
    { numFmtId: 0, fontId: 2, fillId: 0, borderId: 0 },
  ]

  private readonly styleIds = new Map<string, number>()

  private numFmtId(format: string | undefined): number {
    if (!format) return 0
    const existing = this.numFmtIds.get(format)
    if (existing !== undefined) return existing
    const id = this.nextNumFmtId
    this.nextNumFmtId += 1
    this.numFmtIds.set(format, id)
    this.numFmts.push({ id, formatCode: format })
    return id
  }

  private fontId(font: NonNullable<XlsxStyle['font']>): number {
    const entry = {
      name: font.name ?? 'Calibri',
      size: font.size ?? 11,
      bold: font.bold === true,
      italic: font.italic === true,
      color: normaliseColor(font.color),
    }
    const key = JSON.stringify(entry)
    const existing = this.fontIds.get(key)
    if (existing !== undefined) return existing
    // Check built-in fonts too so matching rich fonts reuse them.
    if (entry.name === 'Calibri' && entry.size === 11 && !entry.bold && !entry.italic)
      return 0
    if (
      entry.name === 'Calibri' &&
      entry.size === 11 &&
      entry.bold &&
      !entry.italic &&
      entry.color === 'FFFFFFFF'
    )
      return 1
    if (
      entry.name === 'Calibri' &&
      entry.size === 11 &&
      entry.bold &&
      !entry.italic &&
      !entry.color
    )
      return 2
    const id = this.fonts.length
    this.fonts.push(entry)
    this.fontIds.set(key, id)
    return id
  }

  private fillId(fill: string | null | undefined): number {
    const color = normaliseColor(fill ?? undefined)
    if (!color) return 0
    const existing = this.fillIds.get(color)
    if (existing !== undefined) return existing
    const id = this.fills.length
    this.fills.push(color)
    this.fillIds.set(color, id)
    return id
  }

  private borderId(border: NonNullable<XlsxStyle['border']> | undefined): number {
    if (!border) return 0
    const normalized = {
      left: border.left?.style
        ? {
            style: border.left.style,
            color: normaliseColor(border.left.color) ?? 'FF000000',
          }
        : undefined,
      right: border.right?.style
        ? {
            style: border.right.style,
            color: normaliseColor(border.right.color) ?? 'FF000000',
          }
        : undefined,
      top: border.top?.style
        ? {
            style: border.top.style,
            color: normaliseColor(border.top.color) ?? 'FF000000',
          }
        : undefined,
      bottom: border.bottom?.style
        ? {
            style: border.bottom.style,
            color: normaliseColor(border.bottom.color) ?? 'FF000000',
          }
        : undefined,
    }
    if (!normalized.left && !normalized.right && !normalized.top && !normalized.bottom)
      return 0
    const key = JSON.stringify(normalized)
    const existing = this.borderIds.get(key)
    if (existing !== undefined) return existing
    const id = this.borders.length
    this.borders.push(normalized)
    this.borderIds.set(key, id)
    return id
  }

  style(style: XlsxStyle): number {
    const key = JSON.stringify(style)
    const existing = this.styleIds.get(key)
    if (existing !== undefined) return existing
    const xf: StyleXf = {
      numFmtId: this.numFmtId(style.numFmt),
      fontId: this.fontId(style.font ?? {}),
      fillId: this.fillId(style.fill),
      borderId: this.borderId(style.border),
      alignment: style.alignment,
    }
    const id = this.xfs.length
    this.xfs.push(xf)
    this.styleIds.set(key, id)
    return id
  }

  stylesXml(): string {
    const numFmts =
      this.numFmts.length > 0
        ? `<numFmts count="${this.numFmts.length}">${this.numFmts
            .map(
              (entry) =>
                `<numFmt numFmtId="${entry.id}" formatCode="${xmlEscape(entry.formatCode)}"/>`,
            )
            .join('')}</numFmts>`
        : ''
    const fonts = `<fonts count="${this.fonts.length}">${this.fonts
      .map((font) => {
        const color = font.color ? `<color rgb="${font.color}"/>` : ''
        return `<font>${font.bold ? '<b/>' : ''}${font.italic ? '<i/>' : ''}<sz val="${font.size}"/>${color}<name val="${xmlEscape(font.name)}"/></font>`
      })
      .join('')}</fonts>`
    const fills = `<fills count="${this.fills.length}">${this.fills
      .map((fill, index) => {
        if (index === 0) return '<fill><patternFill patternType="none"/></fill>'
        if (index === 1) return '<fill><patternFill patternType="gray125"/></fill>'
        return `<fill><patternFill patternType="solid"><fgColor rgb="${fill ?? 'FF9A3412'}"/><bgColor indexed="64"/></patternFill></fill>`
      })
      .join('')}</fills>`
    const borders = `<borders count="${this.borders.length}">${this.borders
      .map((border) => {
        if (!border || Object.keys(border).length === 0)
          return '<border><left/><right/><top/><bottom/><diagonal/></border>'
        return `<border>${borderSide('left', border.left)}${borderSide('right', border.right)}${borderSide('top', border.top)}${borderSide('bottom', border.bottom)}<diagonal/></border>`
      })
      .join('')}</borders>`
    const cellXfs = `<cellXfs count="${this.xfs.length}">${this.xfs
      .map((xf) => {
        const alignment = xf.alignment
          ? `<alignment${xf.alignment.horizontal ? ` horizontal="${xf.alignment.horizontal}"` : ''}${xf.alignment.vertical ? ` vertical="${xf.alignment.vertical}"` : ''}${xf.alignment.wrapText ? ' wrapText="1"' : ''}/>`
          : ''
        const attrs = [
          `numFmtId="${xf.numFmtId}"`,
          `fontId="${xf.fontId}"`,
          `fillId="${xf.fillId}"`,
          `borderId="${xf.borderId}"`,
          'xfId="0"',
          xf.numFmtId ? 'applyNumberFormat="1"' : '',
          xf.fontId ? 'applyFont="1"' : '',
          xf.fillId ? 'applyFill="1"' : '',
          xf.borderId ? 'applyBorder="1"' : '',
          alignment ? 'applyAlignment="1"' : '',
        ]
          .filter(Boolean)
          .join(' ')
        return `<xf ${attrs}>${alignment}</xf>`
      })
      .join('')}</cellXfs>`
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts}${fonts}${fills}${borders}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${cellXfs}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  }
}

function freezePaneXml(ref: string | undefined): string {
  if (!ref) return ''
  const match = /^([A-Z]+)(\d+)$/.exec(ref.toUpperCase())
  if (!match) return ''
  const xSplit = columnIndex(match[1]!) - 1
  const ySplit = Number(match[2]) - 1
  const activePane = xSplit > 0 ? (ySplit > 0 ? 'bottomRight' : 'topRight') : 'bottomLeft'
  return `<pane${xSplit > 0 ? ` xSplit="${xSplit}"` : ''}${ySplit > 0 ? ` ySplit="${ySplit}"` : ''} topLeftCell="${ref.toUpperCase()}" activePane="${activePane}" state="frozen"/>`
}

function sheetXml(sheet: XlsxSheet, registry: StyleRegistry): string {
  const rows: string[] = []
  let maxColumns = 1
  const cellXml = (
    rowNumber: number,
    columnNumber: number,
    raw: XlsxCellValue,
    defaultBold = false,
  ): string => {
    const object: XlsxCellObject | null =
      typeof raw === 'object' && raw !== null ? raw : null
    const value: string | number | null | undefined = object
      ? object.value
      : (raw as string | number | null | undefined)
    const formula = object?.formula
    const style = object?.style
    const bold = object ? object.bold === true : defaultBold
    const styleId = style ? registry.style(style) : bold ? 3 : defaultBold ? 1 : 0
    const hasStyle = styleId > 0
    const hasValue = value !== null && value !== undefined && value !== ''
    if (!formula && !hasValue && !hasStyle) return ''
    const ref = `${columnLetter(columnNumber)}${rowNumber}`
    const styleAttr = styleId > 0 ? ` s="${styleId}"` : ''
    if (formula) {
      const formulaBody = formula.startsWith('=') ? formula.slice(1) : formula
      if (typeof value === 'number' && Number.isFinite(value)) {
        return `<c r="${ref}"${styleAttr}><f>${xmlEscape(formulaBody)}</f><v>${value}</v></c>`
      }
      if (typeof value === 'string' && value !== '') {
        return `<c r="${ref}"${styleAttr} t="str"><f>${xmlEscape(formulaBody)}</f><v>${xmlEscape(value)}</v></c>`
      }
      return `<c r="${ref}"${styleAttr}><f>${xmlEscape(formulaBody)}</f></c>`
    }
    if (!hasValue) return `<c r="${ref}"${styleAttr}/>`
    if (typeof value === 'number' && Number.isFinite(value)) {
      return `<c r="${ref}"${styleAttr}><v>${value}</v></c>`
    }
    return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t>${xmlEscape(String(value ?? ''))}</t></is></c>`
  }

  if (Array.isArray(sheet.matrix)) {
    for (const row of sheet.matrix) maxColumns = Math.max(maxColumns, row.length)
    sheet.matrix.forEach((row, rowIndex) => {
      const number = rowIndex + 1
      const cells = row.map((cell, index) => cellXml(number, index + 1, cell)).join('')
      const height = sheet.rowHeights?.[number]
      const attrs = height
        ? ` r="${number}" ht="${height}" customHeight="1"`
        : ` r="${number}"`
      if (cells !== '') rows.push(`<row${attrs}>${cells}</row>`)
      else rows.push(height ? `<row${attrs}/>` : `<row r="${number}"/>`)
    })
  } else {
    const header = sheet.header ?? []
    maxColumns = Math.max(maxColumns, header.length)
    const headerHeight = sheet.rowHeights?.[1]
    rows.push(
      `<row r="1"${headerHeight ? ` ht="${headerHeight}" customHeight="1"` : ''}>${header
        .map((value, index) => {
          const styleId = sheet.requiredColumns?.includes(index + 1) ? 1 : 0
          const styleAttr = styleId ? ` s="${styleId}"` : ''
          return `<c r="${columnLetter(index + 1)}1"${styleAttr} t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`
        })
        .join('')}</row>`,
    )
    ;(sheet.rows ?? []).forEach((row, rowIndex) => {
      const number = rowIndex + 2
      const cells = header
        .map((_, index) => {
          const value = row[index] ?? ''
          if (value === '') return ''
          const styleId = sheet.dateColumns?.includes(index + 1) ? 2 : 0
          const styleAttr = styleId ? ` s="${styleId}"` : ''
          return `<c r="${columnLetter(index + 1)}${number}"${styleAttr} t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`
        })
        .join('')
      const height = sheet.rowHeights?.[number]
      const attrs = height
        ? ` r="${number}" ht="${height}" customHeight="1"`
        : ` r="${number}"`
      rows.push(
        cells !== ''
          ? `<row${attrs}>${cells}</row>`
          : height
            ? `<row${attrs}/>`
            : `<row r="${number}"/>`,
      )
    })
  }
  const columnIndexes = new Set<number>()
  for (const key of Object.keys(sheet.widths ?? {})) columnIndexes.add(Number(key))
  for (const index of sheet.dateColumns ?? []) columnIndexes.add(index)
  const cols =
    columnIndexes.size > 0
      ? `<cols>${[...columnIndexes]
          .sort((a, b) => a - b)
          .map((index) => {
            const width = sheet.widths?.[index]
            const dateStyle = sheet.dateColumns?.includes(index) ? ' style="2"' : ''
            return `<col min="${index}" max="${index}"${width ? ` width="${width}"` : ''}${width ? ' customWidth="1"' : ''}${dateStyle}/>`
          })
          .join('')}</cols>`
      : ''
  const validations =
    sheet.validations && sheet.validations.length > 0
      ? `<dataValidations count="${sheet.validations.length}">${sheet.validations
          .map(
            (rule) =>
              `<dataValidation type="${rule.type}"${rule.operator ? ` operator="${rule.operator}"` : ''} allowBlank="${rule.allowBlank === false ? 0 : 1}" showErrorMessage="1" errorStyle="stop"${rule.prompt ? ` showInputMessage="1" promptTitle="${xmlEscape(rule.promptTitle ?? rule.errorTitle ?? 'Value')}" prompt="${xmlEscape(rule.prompt)}"` : ''} errorTitle="${xmlEscape(rule.errorTitle ?? 'Value')}" error="${xmlEscape(rule.error ?? 'Choose a valid value')}" sqref="${rule.sqref}"><formula1>${xmlEscape(rule.formula1)}</formula1>${rule.formula2 ? `<formula2>${xmlEscape(rule.formula2)}</formula2>` : ''}</dataValidation>`,
          )
          .join('')}</dataValidations>`
      : ''
  const rowCount = Math.max(1, rows.length)
  const sheetPr = sheet.tabColor
    ? `<sheetPr><tabColor rgb="${normaliseColor(sheet.tabColor) ?? sheet.tabColor}"/></sheetPr>`
    : ''
  const pane = freezePaneXml(sheet.freezePane)
  const views = `<sheetViews><sheetView${sheet.showGridLines === false ? ' showGridLines="0"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews>`
  const formatPr =
    sheet.defaultRowHeight !== undefined
      ? `<sheetFormatPr defaultRowHeight="${sheet.defaultRowHeight}" customHeight="1"/>`
      : ''
  const merges =
    sheet.merges && sheet.merges.length > 0
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges
          .map((range) => `<mergeCell ref="${range}"/>`)
          .join('')}</mergeCells>`
      : ''
  const printOptions = sheet.centerHorizontally
    ? '<printOptions horizontalCentered="1"/>'
    : ''
  const margins = sheet.margins
    ? `<pageMargins left="${sheet.margins.left ?? 0.7}" right="${sheet.margins.right ?? 0.7}" top="${sheet.margins.top ?? 0.75}" bottom="${sheet.margins.bottom ?? 0.75}" header="${sheet.margins.header ?? 0.3}" footer="${sheet.margins.footer ?? 0.3}"/>`
    : ''
  const pageSetup =
    sheet.orientation || sheet.paperSize
      ? `<pageSetup${sheet.orientation ? ` orientation="${sheet.orientation}"` : ''}${sheet.paperSize ? ` paperSize="${sheet.paperSize}"` : ''}/>`
      : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sheetPr}<dimension ref="A1:${columnLetter(Math.max(1, maxColumns))}${rowCount}"/>${views}${formatPr}${cols}<sheetData>${rows.join('')}</sheetData>${merges}${validations}${printOptions}${margins}${pageSetup}</worksheet>`
}

export function buildXlsx(sheets: XlsxSheet[]): Buffer {
  const registry = new StyleRegistry()
  const sheetXmls = sheets.map((sheet) => sheetXml(sheet, registry))
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets
    .map(
      (_, index) =>
        `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join(
      '',
    )}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
  const definedNames = sheets
    .map((sheet, index) =>
      sheet.printArea
        ? `<definedName name="_xlnm.Print_Area" localSheetId="${index}">&#39;${xmlEscape(sheet.name.replaceAll("'", "''"))}&#39;!${sheet.printArea}</definedName>`
        : '',
    )
    .filter(Boolean)
    .join('')
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
    .map(
      (sheet, index) =>
        `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}"${sheet.hidden ? ' state="hidden"' : ''} r:id="rId${index + 1}"/>`,
    )
    .join(
      '',
    )}</sheets>${definedNames ? `<definedNames>${definedNames}</definedNames>` : ''}</workbook>`
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
    .map(
      (_, index) =>
        `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
    )
    .join(
      '',
    )}<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
  const files = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes) },
    { name: '_rels/.rels', data: Buffer.from(rootRels) },
    { name: 'xl/workbook.xml', data: Buffer.from(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(workbookRels) },
    { name: 'xl/styles.xml', data: Buffer.from(registry.stylesXml()) },
    ...sheets.map((_, index) => ({
      name: `xl/worksheets/sheet${index + 1}.xml`,
      data: Buffer.from(sheetXmls[index]!),
    })),
  ]
  return writeZip(files)
}

// ---------------------------------------------------------------------------
// Reader.
// ---------------------------------------------------------------------------

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function textRuns(xml: string): string {
  return [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
    .map((match) => decodeXml(match[1] ?? ''))
    .join('')
}

function excelSerialToDate(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000)
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString().slice(0, 10)
}

export function parseXlsx(
  buffer: Buffer,
  dateHeaders: readonly string[] = [],
): { header: string[]; rows: string[][] } {
  const files = unzip(buffer)
  const sheetName =
    [...files.keys()].find((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)) ?? ''
  if (!sheetName) return { header: [], rows: [] }
  const sheet = files.get(sheetName)!.toString('utf8')
  const sharedXml = files.get('xl/sharedStrings.xml')?.toString('utf8') ?? ''
  const shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) =>
    textRuns(match[1] ?? ''),
  )

  const rows: Array<{
    number: number
    cells: Map<number, { value: string; numeric: boolean }>
  }> = []
  for (const rowMatch of sheet.matchAll(/<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const number = Number(rowMatch[1])
    const cells = new Map<number, { value: string; numeric: boolean }>()
    for (const cellMatch of (rowMatch[2] ?? '').matchAll(
      /<c[^>]*r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g,
    )) {
      const index = columnIndex(cellMatch[1] ?? 'A')
      const attrs = cellMatch[2] ?? ''
      const inner = cellMatch[3] ?? ''
      const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? ''
      if (type === 'inlineStr') {
        cells.set(index, { value: textRuns(inner), numeric: false })
        continue
      }
      const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? ''
      if (type === 's') {
        cells.set(index, { value: shared[Number(raw)] ?? '', numeric: false })
      } else if (type === 'str' || type === 'b') {
        cells.set(index, { value: decodeXml(raw), numeric: false })
      } else if (raw !== '') {
        cells.set(index, { value: decodeXml(raw), numeric: true })
      }
    }
    rows.push({ number, cells })
  }
  rows.sort((left, right) => left.number - right.number)
  const headerRow = rows.shift()
  if (!headerRow) return { header: [], rows: [] }
  const width = Math.max(
    ...(headerRow.cells.size > 0 ? [...headerRow.cells.keys()] : [0]),
    ...[0],
  )
  const header: string[] = []
  for (let index = 1; index <= width; index += 1) {
    header.push(headerRow.cells.get(index)?.value.trim() ?? '')
  }
  const cleanHeader = header.map((value) =>
    value
      .replace(/^\ufeff/, '')
      .trim()
      .replace(/\s*\*$/, ''),
  )
  const dateColumns = new Set(
    cleanHeader
      .map((value, index) => (dateHeaders.includes(value) ? index + 1 : 0))
      .filter((value) => value > 0),
  )
  const out: string[][] = []
  for (const row of rows) {
    const values: string[] = []
    for (let index = 1; index <= width; index += 1) {
      const cell = row.cells.get(index)
      if (!cell) {
        values.push('')
      } else if (cell.numeric && dateColumns.has(index)) {
        values.push(excelSerialToDate(Number(cell.value)))
      } else {
        values.push(cell.value.trim())
      }
    }
    out.push(values)
  }
  return { header, rows: out }
}
