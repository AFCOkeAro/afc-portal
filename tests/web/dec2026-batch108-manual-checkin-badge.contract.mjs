import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(path.join(root, 'apps/web/pages/events/[id].vue'), 'utf8')

describe('batch 108 — manual check-in badge printing and print action for checked-in attendees', () => {
  it('queues a badge print automatically on manual registration check-in and preserves accommodation preference', () => {
    assert.match(src, /async function manualCheckIn\(registration: RegistrationRow\)/)
    assert.match(src, /registration_id: registration\.id,\s*\n\s*\}\)/)
    assert.doesNotMatch(
      src,
      /async function manualCheckIn[\s\S]{0,1200}accommodation_needed: false/,
    )
    assert.match(src, /queueBadgeForRegistration\(registration\.id\)/)
    assert.match(src, /Badge not queued:/)
  })

  it('queues a badge automatically after a fresh desk check-in', () => {
    assert.match(
      src,
      /if \(!result\.meta\.already && checkinBadge\.value\.registrationId\)[\s\S]{0,700}queueBadgeForRegistration/,
    )
  })

  it('offers Print badge for already checked-in registrations and confirms reprints', () => {
    assert.match(src, /label: 'Print badge'/)
    assert.match(
      src,
      /async function printRegistrationBadge\(registration: RegistrationRow\)/,
    )
    assert.match(src, /label="Print badge"/)
    assert.match(
      src,
      /registration\.registration_status === 'attended'[\s\S]{0,300}@click="printRegistrationBadge\(registration\)"/,
    )
    assert.match(src, /This badge was already printed\. Queue a reprint\?/)
    assert.match(src, /\.\.\.\(reprint \? \{ reprint: true \} : \{\}\)/)
  })
})
