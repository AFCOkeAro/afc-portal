import { writeZip } from './xlsx'

export interface ReportDocumentSection {
  heading: string
  paragraphs?: string[]
  bullets?: string[]
}

export interface ReportDocument {
  title: string
  subtitle?: string
  sections: ReportDocumentSection[]
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function docxParagraph(
  text: string,
  options: { bold?: boolean; size?: number } = {},
): string {
  const props = [
    options.bold ? '<w:b/>' : '',
    options.size
      ? `<w:sz w:val="${options.size}"/><w:szCs w:val="${options.size}"/>`
      : '',
    '<w:spacing w:after="120"/>',
  ].join('')
  return `<w:p><w:pPr>${props}</w:pPr><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`
}

export function buildDocx(doc: ReportDocument): Buffer {
  const body: string[] = []
  body.push(docxParagraph(doc.title, { bold: true, size: 36 }))
  if (doc.subtitle) body.push(docxParagraph(doc.subtitle, { size: 22 }))
  for (const section of doc.sections) {
    body.push(docxParagraph(section.heading, { bold: true, size: 28 }))
    for (const paragraph of section.paragraphs ?? []) {
      body.push(docxParagraph(paragraph || '—'))
    }
    for (const bullet of section.bullets ?? []) {
      body.push(docxParagraph(`• ${bullet}`))
    }
  }
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
  return writeZip([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes) },
    { name: '_rels/.rels', data: Buffer.from(rootRels) },
    { name: 'word/document.xml', data: Buffer.from(documentXml) },
  ])
}

function pdfEscape(value: string): string {
  return value
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = []
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    if (rawLine === '') {
      lines.push('')
      continue
    }
    let current = ''
    for (const word of rawLine.split(/\s+/)) {
      if (word.length > maxChars) {
        if (current) {
          lines.push(current)
          current = ''
        }
        for (let index = 0; index < word.length; index += maxChars) {
          lines.push(word.slice(index, index + maxChars))
        }
        continue
      }
      const next = current ? `${current} ${word}` : word
      if (next.length > maxChars) {
        lines.push(current)
        current = word
      } else {
        current = next
      }
    }
    if (current) lines.push(current)
  }
  return lines
}

interface PdfLine {
  text: string
  bold?: boolean
  size?: number
}

function buildPdfLines(doc: ReportDocument): PdfLine[] {
  const lines: PdfLine[] = []
  for (const line of wrapText(doc.title, 78))
    lines.push({ text: line, bold: true, size: 18 })
  if (doc.subtitle) {
    for (const line of wrapText(doc.subtitle, 88)) lines.push({ text: line, size: 11 })
  }
  for (const section of doc.sections) {
    lines.push({ text: '', size: 10 })
    for (const line of wrapText(section.heading, 84)) {
      lines.push({ text: line, bold: true, size: 13 })
    }
    for (const paragraph of section.paragraphs ?? []) {
      for (const line of wrapText(paragraph || '—', 92))
        lines.push({ text: line, size: 10 })
    }
    for (const bullet of section.bullets ?? []) {
      for (const line of wrapText(`• ${bullet}`, 92)) lines.push({ text: line, size: 10 })
    }
  }
  return lines
}

export function buildPdf(doc: ReportDocument): Buffer {
  const lines = buildPdfLines(doc)
  const pageHeight = 842
  const marginTop = 56
  const lineHeight = 15
  const usableLines = Math.floor((pageHeight - 112) / lineHeight)
  const pages: PdfLine[][] = []
  for (let index = 0; index < lines.length; index += usableLines) {
    pages.push(lines.slice(index, index + usableLines))
  }
  if (pages.length === 0) pages.push([{ text: doc.title, bold: true, size: 16 }])

  const objects: string[] = []
  const addObject = (content: string): number => {
    objects.push(content)
    return objects.length
  }
  // 1 catalog, 2 pages, 3/4 fonts
  const catalogId = addObject('<< /Type /Catalog /Pages 2 0 R >>')
  const pagesId = addObject('')
  const fontRegular = addObject(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  )
  const fontBold = addObject(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  )
  const pageIds: number[] = []
  for (const [pageIndex, page] of pages.entries()) {
    const commands: string[] = ['BT']
    let y = pageHeight - marginTop
    for (const line of page) {
      if (line.text !== '') {
        const size = line.size ?? 10
        y -= size + 4
        if (y < 44) break
        commands.push(`/${line.bold ? 'F2' : 'F1'} ${size} Tf`)
        commands.push(`1 0 0 1 56 ${y.toFixed(2)} Tm`)
        commands.push(`(${pdfEscape(line.text)}) Tj`)
      } else {
        y -= 7
      }
    }
    commands.push('ET')
    commands.push(
      `BT /F1 9 Tf 1 0 0 1 56 28 Tm (Page ${pageIndex + 1} of ${pages.length}) Tj ET`,
    )
    const stream = commands.join('\n')
    const contentId = addObject(
      `<< /Length ${Buffer.byteLength(stream, 'binary')} >>\nstream\n${stream}\nendstream`,
    )
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 ${pageHeight}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentId} 0 R >>`,
    )
    pageIds.push(pageId)
  }
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')]
  let offset = chunks[0]!.length
  const offsets: number[] = [0]
  objects.forEach((content, index) => {
    offsets.push(offset)
    const chunk = Buffer.from(`${index + 1} 0 obj\n${content}\nendobj\n`, 'binary')
    chunks.push(chunk)
    offset += chunk.length
  })
  const xrefOffset = offset
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.slice(1).map((value) => `${String(value).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>`,
    'startxref',
    String(xrefOffset),
    '%%EOF',
  ].join('\n')
  chunks.push(Buffer.from(xref, 'binary'))
  return Buffer.concat(chunks)
}
