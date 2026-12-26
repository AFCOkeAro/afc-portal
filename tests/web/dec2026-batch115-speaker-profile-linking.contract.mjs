/**
 * AFC-1476 batch 115: speaker/guest sign-ups reuse existing People profiles.
 *
 * Public speaker and guest links now resolve a unique existing directory
 * person by name tokens + verified email/phone. When found, the event
 * registration and event_speakers booking link that person instead of
 * staying external; an existing event registration for that person is
 * reused and marked speaker/guest instead of creating a second seat.
 * Unmatched speakers remain external and no People record is created.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const ROUTE = 'apps/web/server/api/public/speaker-registration.post.ts'

describe('batch 115 — speaker sign-ups link existing People profiles', () => {
  it('resolves a unique existing person from name tokens plus verified contact', () => {
    const src = read(ROUTE)
    assert.match(src, /normalizeEmail,\s*normalizePhoneDigits,\s*normalizePhoneE164/)
    assert.match(src, /async function resolveExistingSpeakerPerson/)
    assert.match(src, /function speakerNameMatchesPerson/)
    assert.match(src, /function speakerContactMatchesPerson/)
    assert.match(src, /wanted\.every\(\(token\) => have\.has\(token\)\)/)
    assert.match(src, /matches\.length === 1 \? matches\[0\]!\.id : null/)
    assert.match(src, /_or: clauses/)
    assert.match(src, /limit: 20/)
  })

  it('reuses an existing event registration and changes its category to speaker/guest', () => {
    const src = read(ROUTE)
    assert.match(src, /async function findEventRegistrationForPerson/)
    assert.match(src, /async function saveSpeakerRegistration/)
    assert.match(src, /person: \{ _eq: personId \}/)
    assert.match(src, /participant_category: input\.registrationRole/)
    assert.match(
      src,
      /registration_status:\s*existing\.registration_status === \x27attended\x27 \? \x27attended\x27 : \x27confirmed\x27/,
    )
    assert.match(src, /already_registered: true/)
  })

  it('stores the matched person on both the registration and speaker booking', () => {
    const src = read(ROUTE)
    assert.match(src, /body: \{ person: personId, gender: sex \}/)
    assert.match(src, /person: input\.personId,\s*gender: input\.sex,/)
    assert.match(src, /person: personId,\s*external_name: personId \? null : name,/)
    assert.match(src, /findSpeakerBookingForPerson/)
    assert.match(src, /registration: created\.data\.id/)
  })

  it('keeps unmatched speakers external and never creates People records here', () => {
    const src = read(ROUTE)
    assert.match(src, /external_name: personId \? null : name/)
    assert.doesNotMatch(src, /\/items\/people[\s\S]{0,80}method:\s*\x27POST\x27/)
    assert.match(src, /A speaker or guest never creates a People record here/)
  })

  it('links guests to existing People profiles too', () => {
    const src = read(ROUTE)
    assert.match(src, /const guestPersonId = await resolveExistingSpeakerPerson/)
    assert.match(src, /personId: guestPersonId/)
    assert.match(src, /body: \{ person: guestPersonId, gender: guestSex \}/)
  })
})
