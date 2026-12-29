/**
 * AFC-1476 Dec 2026 batch 54 contract:
 * - People list shows an email-bounced badge and a working filter so staff can
 *   find and correct blocked addresses.
 * - Person profile shows the bounce reason visibly.
 * - Telegram attendance saves: migration 0259 widens attendance_sheets.source
 *   to accept 'telegram' (the mini app route already writes it).
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

const MIGRATION =
  'services/directus/schema/migrations/20261222_0259_attendance_telegram_source.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261222_0259_attendance_telegram_source.down.sql'

describe('People email-bounced visibility and Telegram attendance source', () => {
  it('migration 0259 accepts Telegram attendance sheets and rolls back safely', () => {
    assert.ok(exists(MIGRATION))
    assert.ok(exists(DOWN))
    assert.ok(exists('tests/db/190_attendance_telegram_source.sql'))
    const sql = codeOf(MIGRATION)
    assert.match(sql, /DROP CONSTRAINT IF EXISTS attendance_sheets_source_check/)
    assert.match(
      sql,
      /CHECK \(source IN \('staff', 'pin', 'telegram'\)\)/,
      'source check includes telegram',
    )
    const down = codeOf(DOWN)
    assert.match(
      down,
      /refusing to roll back Telegram attendance source while telegram attendance sheets exist/,
    )
    assert.match(down, /CHECK \(source IN \('staff', 'pin'\)\)/)
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /source: 'telegram'/)
    assert.match(route, /'\/items\/attendance_sheets'/)
  })

  it('people API exposes an email_bounce filter', () => {
    const api = codeOf('apps/web/server/api/people/index.get.ts')
    assert.match(api, /multiQueryValues\(query\.email_bounce,/)
    assert.match(api, /allowed: \['bounced', 'not_bounced'\]/)
    assert.match(api, /email_bounce must be bounced or not_bounced/)
    assert.match(api, /\{ email_bounced: \{ _eq: true \} \}/)
    assert.match(api, /\{ email_bounced: \{ _eq: false \} \}/)
  })

  it('people list has the bounce filter and identifying badges', () => {
    const page = codeOf('apps/web/pages/people/index.vue')
    assert.match(
      page,
      /const emailBounceStates = ref<string\[\]>\(queryParamArray\('email_bounce'\)\)/,
    )
    assert.match(page, /\{ label: 'Bounced — sending blocked', value: 'bounced' \}/)
    assert.match(page, /\{ label: 'Not bounced', value: 'not_bounced' \}/)
    assert.match(page, /email_bounce: emailBounceStates\.value\.join\(','\)/)
    assert.match(page, /label="Email status"/)
    assert.match(page, /Filter by email bounce status/)
    assert.match(
      page,
      /Email status: \$\{optionLabels\(emailBounceOptions, emailBounceStates\.value\)\}/,
    )
    assert.match(page, /case 'emailBounce':\s*\n\s*emailBounceStates\.value = \[\]/)
    assert.match(page, /v-if="person\.email_bounced"/)
    assert.match(page, /Email bounced/)
    assert.match(page, /Sending is blocked until the address is corrected/)
  })

  it('person profile shows the bounce reason visibly', () => {
    const page = codeOf('apps/web/pages/people/[id].vue')
    assert.match(page, /Email bounced — sending is blocked/)
    assert.match(page, /person\.email_bounce_reason/)
    assert.match(page, /Change the email address above to clear this block\./)
    assert.match(
      read('packages/shared/src/types.ts'),
      /email_bounce_reason\?: string \| null/,
    )
  })
})
