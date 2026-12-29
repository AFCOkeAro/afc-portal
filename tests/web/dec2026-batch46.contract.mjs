/**
 * AFC-1476 Dec 2026 batch 46 contract:
 * - Telegram badge scanner asks whether accommodation is needed for a
 *   residential event before the first check-in (with a preview step and a
 *   stored answer reused on repeat scans).
 * - Every Telegram scanner check-in queues a badge/ticket print job (deduped
 *   if one already exists), including room-hold awareness for accommodation.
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

describe('Telegram scanner accommodation prompt and badge print queue', () => {
  it('GET exposes is_residential on scanner events', () => {
    const get = codeOf('apps/web/server/api/telegram/mini/badge-scanner.get.ts')
    assert.match(get, /private_roles,is_residential/)
    assert.match(get, /is_residential\?: boolean \| null/)
    assert.match(get, /is_residential: row\.is_residential === true/)
  })

  it('POST previews residential scans and records accommodation on check-in', () => {
    const post = codeOf('apps/web/server/api/telegram/mini/badge-scanner.post.ts')
    assert.match(post, /accommodation_needed: z\.boolean\(\)\.optional\(\)/)
    assert.match(post, /preview: z\.boolean\(\)\.optional\(\)/)
    assert.match(post, /participant_category,accommodation_needed/)
    assert.match(
      post,
      /fields: 'id,title,branch,status,is_private,private_roles,is_residential'/,
    )
    assert.match(post, /if \(form\.preview\)/)
    assert.match(post, /is_residential: eventRow\.is_residential === true/)
    assert.match(
      post,
      /accommodation_needed:\s*\n?\s*typeof row\.accommodation_needed === 'boolean'/,
    )
    assert.match(post, /providedAccommodation/)
    assert.match(post, /effectiveAccommodation/)
    assert.match(
      post,
      /\.\.\.\(providedAccommodation !== null\s*\n?\s*\? \{ accommodation_needed: providedAccommodation \}/,
    )
  })

  it('queues a badge print job for new and repeat scans with dedupe and room hold', () => {
    const post = codeOf('apps/web/server/api/telegram/mini/badge-scanner.post.ts')
    assert.match(
      post,
      /import \{[^}]*roomForRegistration[^}]*\} from '\.\.\/\.\.\/\.\.\/utils\/accommodation'/,
    )
    assert.match(post, /queueTelegramBadgePrint/)
    assert.match(post, /const badgePrint = await queueTelegramBadgePrint/)
    assert.match(post, /\/items\/event_print_jobs/)
    assert.match(post, /participant_name: attendeeNameOf\(row\)/)
    assert.match(post, /event_name: String\(eventRow\.title \?\? 'Event'\)/)
    assert.match(post, /room_code: room\?\.room_code \?\? null/)
    assert.match(post, /room_name: room\?\.name \?\? null/)
    assert.match(post, /status: 'queued'/)
    assert.match(post, /source: 'staff'/)
    assert.match(post, /duplicate: true/)
    assert.match(post, /held_for_room: accommodationNeeded === true && !room/)
    assert.match(post, /badge_print: badgePrint/)
  })

  it('Telegram scanner UI asks accommodation and reports badge queued/printed', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /interface MiniScannerEvent[\s\S]*?is_residential: boolean/)
    assert.match(page, /interface MiniScannerPending/)
    assert.match(page, /scannerPending/)
    assert.match(page, /preview: true/)
    assert.match(page, /selectedEvent\?\.is_residential/)
    assert.match(page, /Accommodation needed\?/)
    assert.match(page, /Yes — needs accommodation/)
    assert.match(page, /No — day attendee/)
    assert.match(page, /answerScannerAccommodation/)
    assert.match(page, /accommodation_needed: answer\.accommodationNeeded/)
    assert.match(page, /scannerBadgePrintMessage/)
    assert.match(page, /Badge queued/)
    assert.match(page, /Badge already printed/)
    assert.match(page, /interface MiniScannerBadgePrint/)
  })
})
