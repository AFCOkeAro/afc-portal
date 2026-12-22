/**
 * AFC-1476 Dec 2026 batch 36 contract:
 * - Profile group headings/subtotals render only when a group contains
 *   multiple rows (branches by zone, BSC by branch/zone); single-row groups
 *   in zone branch details / workers-by-branch stay flat.
 * - Telegram Quarterly Report is not granted merely because someone can
 *   submit a Youth monthly report; it requires positional pastoral leadership
 *   or an events create/update grant.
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

describe('Profile subtotals only for real multi-row groups', () => {
  it('gates group headings and subtotal rows on group.rows.length > 1', () => {
    const web = codeOf('apps/web/components/HierarchyProfileView.vue')
    const matches = web.match(/showProfileGroups && group\.rows\.length > 1/g) ?? []
    assert.ok(
      matches.length >= 12,
      `expected all group rows gated, got ${matches.length}`,
    )
    assert.doesNotMatch(web, /<tr[^>]*v-if="showProfileGroups"/)

    const tg = codeOf('apps/web/pages/telegram/app.vue')
    const tgMatches = tg.match(/showProfileGroups && group\.rows\.length > 1/g) ?? []
    assert.ok(
      tgMatches.length >= 12,
      `expected Telegram group rows gated, got ${tgMatches.length}`,
    )
    assert.doesNotMatch(tg, /<tr[^>]*v-if="showProfileGroups"/)
    assert.match(
      tg,
      /Tap a zone heading to collapse\/expand when a table groups multiple/,
    )
  })
})

describe('Telegram Quarterly Report is not a Youth-report side effect', () => {
  it('requires leaderOffice or events create/update, not canSubmitYouthReport', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(
      access,
      /const canSubmitQuarterlyReport =\s*\n?\s*canSection\(scope, 'office'\) &&\s*\n?\s*\(leaderOffice \|\|\s*\n?\s*can\(scope, 'events', 'create'\) \|\|\s*\n?\s*can\(scope, 'events', 'update'\)\)/,
    )
    assert.match(
      access,
      /const leaderOffice = positionalPastorFallback && canSection\(scope, 'office'\)/,
    )
    const quarterlyBlock = access.slice(
      access.indexOf('const canSubmitQuarterlyReport'),
      access.indexOf('const canSubmitFeedback'),
    )
    assert.doesNotMatch(quarterlyBlock, /canSubmitYouthReport/)
  })
})
