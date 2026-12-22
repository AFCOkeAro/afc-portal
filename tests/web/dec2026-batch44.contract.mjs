/**
 * AFC-1476 Dec 2026 batch 44 contract:
 * - The private speaker registration link also accepts guests/assistants.
 * - A speaker can tick a checkbox to enter one guest/assistant's details in the
 *   same submit, or a guest can use the link separately via the speaker/guest
 *   dropdown.
 * - Guests land as event registrations with participant_category guest and
 *   source speaker_guest (not as event_speakers bookings).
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

describe('Speaker registration link: guests and assistants', () => {
  it('ships migration 0255 for guest category and speaker_guest source', () => {
    const up = read(
      'services/directus/schema/migrations/20261222_0255_speaker_guest_registration.sql',
    )
    assert.match(up, /event_registrations_participant_category_check/)
    assert.match(up, /'participant', 'speaker', 'guest', 'senior_friend', 'volunteer'/)
    assert.match(up, /event_registrations_extra_categories_check/)
    assert.match(up, /event_registrations_source_check/)
    assert.match(up, /'public_form', 'staff', 'speaker', 'speaker_guest'/)
    const down = read(
      'services/directus/schema/migrations/rollback/20261222_0255_speaker_guest_registration.down.sql',
    )
    assert.match(down, /refusing to roll back speaker guest registrations/)
    assert.match(down, /DROP CONSTRAINT IF EXISTS event_registrations_source_check/)
    assert.match(down, /source IN \('public_form', 'staff', 'speaker'\)/)
    assert.ok(existsSync(path.join(root, 'tests/db/186_speaker_guest_registration.sql')))
  })

  it('exposes guest / assistant in shared categories, segments and room types', () => {
    const types = codeOf('packages/shared/src/types.ts')
    assert.match(
      types,
      /'participant',\s*'speaker',\s*'guest',\s*'senior_friend',\s*'volunteer'/,
    )
    assert.match(types, /guest: 'Guest \/ Assistant'/)
    const segments = codeOf('packages/shared/src/registration-segments.ts')
    assert.match(segments, /'guest',/)
    assert.match(segments, /guest: 'Guests \/ Assistants'/)
    assert.match(segments, /case 'guest':/)
    const accommodation = codeOf('packages/shared/src/accommodation.ts')
    assert.match(
      accommodation,
      /'participant',\s*'speaker',\s*'guest',\s*'senior_friend',\s*'volunteer'/,
    )
    const messaging = codeOf('apps/web/server/utils/registration-messaging.ts')
    assert.match(messaging, /guest: 'Guest \/ Assistant'/)
    const manager = codeOf('apps/web/components/RegistrationManageModal.vue')
    assert.match(manager, /Guest \/ Assistant/)
    const rooms = codeOf('apps/web/components/EventAccommodationPanel.vue')
    assert.match(rooms, /Guest \/ Assistant/)
  })

  it('accepts speaker/guest role, optional guest details and validates them', () => {
    const route = codeOf('apps/web/server/api/public/speaker-registration.post.ts')
    assert.match(route, /registration_role/)
    assert.match(route, /with_guest/)
    assert.match(route, /guest_name/)
    assert.match(route, /guest_sex/)
    assert.match(route, /guest_phone/)
    assert.match(route, /guest_email/)
    assert.match(route, /guest_consent_whatsapp/)
    assert.match(route, /invalid_registration_role/)
    assert.match(route, /invalid_guest_name/)
    assert.match(route, /invalid_guest_sex/)
    assert.match(route, /invalid_guest_phone/)
    assert.match(route, /invalid_guest_email/)
    // Existing speaker registration contract still literal.
    assert.match(route, /participant_category: 'speaker'/)
    assert.match(route, /source: 'speaker'/)
  })

  it('registers guests as event registrations, not speaker bookings', () => {
    const route = codeOf('apps/web/server/api/public/speaker-registration.post.ts')
    assert.match(route, /participant_category: 'guest'/)
    assert.match(route, /source: 'speaker_guest'/)
    assert.match(
      route,
      /if \(registrationRole === 'speaker'\) \{\s*await directusFetch\(event, '\/items\/event_speakers'/,
    )
    assert.match(route, /findExistingSpeakerRegistration/)
    assert.match(route, /registration_role: registrationRole/)
    assert.match(route, /guest:\s*guest/)
    assert.match(route, /sendSpeakerTicketWhatsapp/)
    assert.match(route, /guestConsentWhatsapp/)
    const notify = codeOf('apps/web/server/utils/telegram-notify.ts')
    assert.match(notify, /registrationRole\?: 'speaker' \| 'guest'/)
    assert.match(notify, /guestName\?: string \| null/)
    assert.match(notify, /Guest \/ Assistant/)
  })

  it('renders the role dropdown, guest checkbox and guest fields on the page', () => {
    const page = codeOf('apps/web/pages/speaker/[slug].vue')
    assert.match(page, /registration_role/)
    assert.match(page, /roleOptions/)
    assert.match(page, /Guest \/ Assistant/)
    assert.match(page, /label="Registering as"/)
    assert.match(page, /I am coming with a guest or assistant/)
    assert.match(page, /Guest \/ assistant details/)
    assert.match(page, /v-model="form\.guest_name"/)
    assert.match(page, /v-model="form\.guest_sex"/)
    assert.match(page, /v-model="form\.guest_phone"/)
    assert.match(page, /v-model="form\.guest_email"/)
    assert.match(page, /v-model="form\.guest_consent_whatsapp"/)
    assert.match(page, /with_guest: withGuest\.value/)
    assert.match(page, /guestResult/)
    assert.match(page, /Register as a guest \/ assistant/)
    const manager = codeOf('apps/web/components/SpeakerManager.vue')
    assert.match(manager, /Copy speaker & guest link/)
  })
})
