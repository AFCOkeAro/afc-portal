import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 125 — attendance report image fonts', () => {
  it('installs fonts in the web runtime image and uses a font fallback chain', () => {
    const dockerfile = read('apps/web/Dockerfile')
    assert.match(dockerfile, /FROM node:20-bookworm-slim AS runtime/)
    assert.match(dockerfile, /fonts-liberation/)
    assert.match(dockerfile, /fonts-dejavu-core/)
    assert.match(dockerfile, /fontconfig/)
    const image = read('apps/web/server/utils/attendance-report-image.ts')
    assert.match(image, /Liberation Sans, DejaVu Sans, Arial, Helvetica, sans-serif/)
    assert.match(image, /defaultFontFamily: 'Liberation Sans'/)
    assert.doesNotMatch(image, /defaultFontFamily: 'Arial'/)
    assert.match(image, /REPORT_IMAGE_WIDTH = 1080/)
    assert.match(image, /REPORT_IMAGE_HEIGHT = 1920/)
    assert.match(image, /portraitReportSvg/)
    assert.match(image, /preserveAspectRatio="xMidYMin meet"/)
    assert.match(image, /REPORT_PAGE_WIDTH = 1044/)
    assert.match(image, /REPORT_PAGE_HEIGHT = 1884/)
    assert.match(image, /fitBranchBody/)
    assert.match(image, /numericColumns/)
    assert.match(image, /body.height \+ 86/)
    assert.match(
      image,
      /if \(svg.includes\(`width="\$\{REPORT_IMAGE_WIDTH\}" height=`\)\) return svg/,
    )
  })
})
