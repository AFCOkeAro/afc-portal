/**
 * AFC-1250/AFC-1307a contract tests — the dumb public QR renderer.
 *
 * The WhatsApp template message links its image component to this endpoint
 * (Meta accepts a template image only by public link, never inline bytes).
 * It must stay a DUMB renderer: any code-shaped string renders, no DB
 * read, no PII, no code validation — check-in
 * (POST /api/events/[id]/check-in) stays the sole code validator, so this
 * endpoint is not an enumeration oracle.
 *
 * Run: node --test tests/web/ticket-qr-endpoint.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { ticketQrPng } from '../../apps/web/server/utils/ticket-delivery.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

const ROUTE = 'apps/web/server/api/tickets/qr/[code].get.ts'

describe('the public QR endpoint is a dumb renderer', () => {
  it('no DB, no lookup, no validation — h3 plus the pure builder only', () => {
    const src = codeOf(ROUTE)
    assert.doesNotMatch(src, /directus|listItems|findScopedItem|\$fetch|fetch\(/i)
    assert.match(src, /from 'h3'/)
    assert.match(
      src,
      /import \{ ticketQrPng \} from '\.\.\/\.\.\/\.\.\/utils\/ticket-delivery'/,
    )
    // Prove it by hand: the route file's only imports are h3 + the builder.
    const imports = read(ROUTE)
      .split('\n')
      .filter((line) => line.startsWith('import '))
    assert.equal(imports.length, 2)
  })

  it('the builder renders arbitrary strings to PNG bytes', () => {
    for (const code of ['YS-ABC123', 'arbitrary-string', 'a.b_c-d']) {
      const png = ticketQrPng(code)
      assert.ok(png.length > 8, `${code} renders a payload`)
      assert.equal(png[0], 0x89)
      assert.equal(String.fromCharCode(...png.slice(1, 4)), 'PNG')
    }
  })

  it('answers image/png with a public numeric cache header', () => {
    const src = codeOf(ROUTE)
    assert.match(src, /'Content-Type', 'image\/png'/)
    // Seconds as a plain number, never a quoted duration string.
    assert.match(src, /'Cache-Control', 'public, max-age=\d+, immutable'/)
  })

  it('rejects blank, over-length and non-code inputs with 400', () => {
    const src = codeOf(ROUTE)
    assert.match(src, /code\.length > 64/)
    assert.match(src, /A-Za-z0-9\._-/)
    assert.match(src, /statusCode: 400/)
  })

  it('blank input renders an empty payload, never an error', () => {
    assert.equal(ticketQrPng('').length, 0)
  })
})
