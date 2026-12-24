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

export type XlsxCellValue =
  | string
  | number
  | null
  | undefined
  | {
      value?: string | number | null
      formula?: string
      bold?: boolean
    }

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

// ---------------------------------------------------------------------------
// Writer.
// ---------------------------------------------------------------------------

function sheetXml(sheet: XlsxSheet): string {
  const rows: string[] = []
  let maxColumns = 1
  const cellXml = (
    rowNumber: number,
    columnNumber: number,
    raw: XlsxCellValue,
    defaultBold = false,
  ): string => {
    if (raw === null || raw === undefined || raw === '') return ''
    let value: string | number | null | undefined = raw as string | number
    let formula: string | undefined
    let bold = defaultBold
    if (typeof raw === 'object') {
      value = raw.value
      formula = raw.formula
      bold = raw.bold === true
    }
    const ref = `${columnLetter(columnNumber)}${rowNumber}`
    if (formula) {
      const style = bold ? ' s="3"' : ''
      const cached =
        typeof value === 'number' && Number.isFinite(value)
          ? `<v>${value}</v>`
          : typeof value === 'string' && value !== ''
            ? `<v>${xmlEscape(value)}</v>`
            : ''
      return `<c r="${ref}"${style}><f>${xmlEscape(formula)}</f>${cached}</c>`
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return `<c r="${ref}"${bold ? ' s="3"' : ''}><v>${value}</v></c>`
    }
    const text = String(value ?? '')
    if (text === '') return ''
    const style = bold ? ' s="3"' : defaultBold ? ' s="1"' : ''
    return `<c r="${ref}" t="inlineStr"${style}><is><t>${xmlEscape(text)}</t></is></c>`
  }

  if (Array.isArray(sheet.matrix)) {
    for (const row of sheet.matrix) maxColumns = Math.max(maxColumns, row.length)
    sheet.matrix.forEach((row, rowIndex) => {
      const number = rowIndex + 1
      const cells = row.map((cell, index) => cellXml(number, index + 1, cell)).join('')
      if (cells !== '') rows.push(`<row r="${number}">${cells}</row>`)
      else rows.push(`<row r="${number}"/>`)
    })
  } else {
    const header = sheet.header ?? []
    maxColumns = Math.max(maxColumns, header.length)
    rows.push(
      `<row r="1">${header
        .map((value, index) => {
          const style = sheet.requiredColumns?.includes(index + 1) ? ' s="1"' : ''
          return `<c r="${columnLetter(index + 1)}1" t="inlineStr"${style}><is><t>${xmlEscape(value)}</t></is></c>`
        })
        .join('')}</row>`,
    )
    ;(sheet.rows ?? []).forEach((row, rowIndex) => {
      const number = rowIndex + 2
      const cells = header
        .map((_, index) => {
          const value = row[index] ?? ''
          if (value === '') return ''
          const dateStyle = sheet.dateColumns?.includes(index + 1) ? ' s="2"' : ''
          return `<c r="${columnLetter(index + 1)}${number}" t="inlineStr"${dateStyle}><is><t>${xmlEscape(value)}</t></is></c>`
        })
        .join('')
      rows.push(`<row r="${number}">${cells}</row>`)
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
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${columnLetter(Math.max(1, maxColumns))}${rowCount}"/>${cols}<sheetData>${rows.join('')}</sheetData>${validations}</worksheet>`
}

export function buildXlsx(sheets: XlsxSheet[]): Buffer {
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
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
    .map(
      (sheet, index) =>
        `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}"${sheet.hidden ? ' state="hidden"' : ''} r:id="rId${index + 1}"/>`,
    )
    .join('')}</sheets></workbook>`
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
    .map(
      (_, index) =>
        `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
    )
    .join(
      '',
    )}<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF9A3412"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`
  const files = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes) },
    { name: '_rels/.rels', data: Buffer.from(rootRels) },
    { name: 'xl/workbook.xml', data: Buffer.from(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(workbookRels) },
    { name: 'xl/styles.xml', data: Buffer.from(styles) },
    ...sheets.map((sheet, index) => ({
      name: `xl/worksheets/sheet${index + 1}.xml`,
      data: Buffer.from(sheetXml(sheet)),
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
