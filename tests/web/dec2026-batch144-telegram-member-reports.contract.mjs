/**
 * AFC-1476 Dec 2026 batch 144 contract:
 * - Member/No Access accounts with positional ministry or treasurer access
 *   receive the Reports (and Finance) portal menu in the Telegram mini app.
 *
 * Run: node --test tests/web/dec2026-batch144-telegram-member-reports.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('Telegram reports module for positional member accounts', () => {
  const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')

  it('adds a Reports portal section for member-only positional roles', () => {
    assert.match(sections, /if \(memberOnlyAccount\) \{[\s\S]*portal-finance/)
    assert.match(sections, /key: 'portal-reports'/)
    assert.match(sections, /webPortalSectionTiles\(access, 'reports'\)/)
    assert.match(sections, /portal pages and downloads/)
  })
})
