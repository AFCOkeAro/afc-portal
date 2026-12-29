/**
 * AFC-1476 Dec 2026 batch 32 contract:
 * - Event organisers with writable registration access can use the Telegram
 *   badge scanner for their assigned events without a Directus staff role.
 * - Event registration accepts no email/phone (onsite teens): email is
 *   optional in the shared schema and public form, and no account/password
 *   is required when there is no email.
 * - Staff walk-in registration offers an onsite "check in now and queue badge
 *   print" flow, giving an immediate badge after registration.
 * - Custom-role rename mirrors role_grant_overrides by role_key.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { registrationFormSchema } =
  await import('../../packages/shared/src/schemas/registration.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('event organiser badge scanning without a Directus role', () => {
  it('loads writable registration collaborators for the linked person', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /\/items\/event_collaborators/)
    assert.match(access, /organiserIdentityIds/)
    assert.match(access, /areas\.includes\('registration'\)/)
    assert.match(access, /!readOnly\.includes\('registration'\)/)
    assert.match(access, /organiserRegistrationEventIds\.push/)
    assert.match(access, /const staffScanBadges =/)
    assert.match(
      access,
      /const canScanBadges = staffScanBadges \|\| organiserRegistrationEventIds\.length > 0/,
    )
    assert.match(access, /event organiser/)
  })

  it('scanner GET returns assigned events even outside branch scope', () => {
    const get = codeOf('apps/web/server/api/telegram/mini/badge-scanner.get.ts')
    assert.match(get, /access\.organiserRegistrationEventIds/)
    assert.match(get, /const scannerScopeFilter =/)
    assert.match(get, /_or: \[scopeFilter, \{ id: \{ _in: organiserEventIds \} \}\]/)
    assert.match(get, /organiserEventSet\.has\(String\(row\.id\)\)/)
  })

  it('scanner POST refuses events the organiser is not assigned to', () => {
    const post = codeOf('apps/web/server/api/telegram/mini/badge-scanner.post.ts')
    assert.match(
      post,
      /const organiserAssigned = access\.organiserRegistrationEventIds\.includes\(form\.event\)/,
    )
    assert.match(post, /if \(!access\.staffScanBadges && !organiserAssigned\)/)
    assert.match(post, /if \(!organiserAssigned\) \{/)
    assert.match(post, /organiser_area_forbidden/)
  })
})

describe('event registration without email or account/password', () => {
  it('accepts name-only adult and guardian-consented teen registrations', () => {
    const adult = registrationFormSchema.safeParse({
      event: 'event-1',
      registrant_first_name: 'Ada',
      registrant_last_name: 'Okafor',
      gender: 'female',
      age_group: 'adult',
    })
    assert.equal(adult.success, true)
    assert.equal(adult.data.email, null)
    const blankEmail = registrationFormSchema.safeParse({
      event: 'event-1',
      registrant_first_name: 'Ada',
      registrant_last_name: 'Okafor',
      gender: 'female',
      email: '',
      age_group: 'adult',
    })
    assert.equal(blankEmail.success, true)
    assert.equal(blankEmail.data.email, null)
    const teen = registrationFormSchema.safeParse({
      event: 'event-1',
      registrant_first_name: 'Bola',
      registrant_last_name: 'Okafor',
      gender: 'female',
      age_group: 'teen',
      guardian_name: 'Parent Okafor',
      guardian_phone: '+2348031234568',
      guardian_consent: true,
    })
    assert.equal(teen.success, true)
    assert.equal(teen.data.email, null)
  })

  it('keeps invalid email validation when an email is supplied', () => {
    const invalid = registrationFormSchema.safeParse({
      event: 'event-1',
      registrant_first_name: 'Ada',
      registrant_last_name: 'Okafor',
      gender: 'female',
      email: 'not-an-email',
      age_group: 'adult',
    })
    assert.equal(invalid.success, false)
  })

  it('public form does not require email and server tolerates null/blank', () => {
    const page = codeOf('apps/web/pages/register.vue')
    assert.doesNotMatch(page, /next === 4 && !form\.email\.trim\(\)/)
    assert.match(page, /label="Email \(optional\)"/)
    const route = codeOf('apps/web/server/api/register.post.ts')
    assert.match(
      route,
      /String\(form\.email \?\? ''\)[\s\S]{0,80}\.trim\(\)[\s\S]{0,40}\.toLowerCase\(\) !== membershipClaim\.email/,
    )
    // The no-email identity path creates the person and returns without provisioning a login.
    const identity = read('apps/web/server/utils/registration-identity.ts')
    assert.match(identity, /if \(email === ''\) return none/)
    assert.match(
      identity,
      /No email was given, so contact the church office to add one and set up sign-in/,
    )
  })
})

describe('onsite registration can check in and queue a badge immediately', () => {
  it('walk-in modal offers check-in and print and posts both after create', () => {
    const modal = codeOf('apps/web/components/RegistrationCreateModal.vue')
    assert.match(modal, /check_in_now: false/)
    assert.match(modal, /Check in now and queue badge print/)
    assert.match(
      modal,
      /api\.post\([\s\S]{0,160}?\/api\/events\/\$\{props\.eventId\}\/registrations`[\s\S]{0,100}parsed\.data/,
    )
    assert.match(modal, /api\.post\(`\/api\/events\/\$\{props\.eventId\}\/check-in`/)
    assert.match(modal, /registration_id: created\.data\.id/)
    assert.match(modal, /api\.post\(`\/api\/events\/\$\{props\.eventId\}\/print-jobs`/)
    assert.match(modal, /saved: \[message\?: string\]/)
    assert.match(modal, /label="Email \(optional\)"/)
    const page = codeOf('apps/web/pages/events/[id].vue')
    assert.match(page, /:can-check-in="canUpdateRegistrations"/)
    assert.match(page, /afterRegistrationSaved\(message\?: string\)/)
    assert.match(page, /@saved="afterRegistrationSaved\(\$event\)"/)
    assert.match(page, /registrationActionMessage\.value = message/)
  })

  it('custom-role rename updates override rows by role_key', () => {
    const patch = codeOf('apps/web/server/api/admin/roles/[id].patch.ts')
    assert.match(patch, /overrideRoleKeys\(oldName\)/)
    assert.match(patch, /filter: \{ role_key: \{ _in: overrideRoleKeys\(oldName\) \} \}/)
    assert.match(patch, /body: \{ role_key: name \}/)
    assert.doesNotMatch(patch, /body: \{ role: name \}/)
  })
})
