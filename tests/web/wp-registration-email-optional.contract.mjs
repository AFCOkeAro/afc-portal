/**
 * Current event registration — email optional across WordPress + portal.
 *
 * The form still requires phone (the event identity channel) but a visitor
 * without an email must be able to complete membership + event registration:
 *  - WordPress markup, handler and lookup do not require an email;
 *  - the portal membership route accepts no email, preserves an existing
 *    email on update, and skips account/welcome mail when there is no email;
 *  - the event step's completeness check does not block a phone-only row on
 *    the missing email field.
 *
 * Run: node --experimental-strip-types --test tests/web/wp-registration-email-optional.contract.mjs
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

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const theme = 'services/wp/theme/afc-pathway-child'

const functions = read(`${theme}/functions.php`)
const modernForm = read(`${theme}/patterns/modern-registration.php`)
const embedForm = read(`${theme}/patterns/registration-embed.php`)
const registrationJs = read(`${theme}/assets/registration.js`)
const lookupJs = read(`${theme}/assets/registration-lookup.js`)
const profileJs = read(`${theme}/assets/registration-profile.js`)
const confirmationJs = read(`${theme}/assets/confirmation.js`)
const confirmationPattern = read(`${theme}/patterns/modern-confirmation.php`)
const membership = read('apps/web/server/api/public/membership.post.ts')
const registerRoute = read('apps/web/server/api/register.post.ts')
const profileCompleteness = read('packages/shared/src/profile-completeness.ts')

const { isProfileComplete, missingProfileFields } =
  await import('../../packages/shared/src/profile-completeness.ts')

describe('WordPress current-event form', () => {
  it('marks the main email field optional and removes required', () => {
    assert.match(
      modernForm,
      /for="afc-email">Email address <span class="afc-field__optional">optional<\/span>/,
    )
    assert.match(
      modernForm,
      /<input class="afc-input" id="afc-email" name="email" type="email" autocomplete="email" placeholder="you@example\.com">/,
    )
    assert.doesNotMatch(modernForm, /id="afc-email"[^>]*required="required"/)
    assert.match(modernForm, /Email is optional/)
    assert.match(modernForm, /ticket code[^<]*confirmation page/i)
  })

  it('lets the identity lookup work with surname + phone only', () => {
    assert.match(
      modernForm,
      /for="afc-lookup-email">Email address <span class="afc-field__optional">optional<\/span>/,
    )
    assert.match(lookupJs, /if \(!surname \|\| \(!email && !phone\)\)/)
  })

  it('accepts a blank email in the server handler but still rejects a malformed one', () => {
    assert.doesNotMatch(functions, /if \( '' === \$email \|\| ! is_email\( \$email \) \)/)
    assert.match(
      functions,
      /if \( '' !== \$email_raw && \( '' === \$email \|\| ! is_email\( \$email \) \) \)/,
    )
    assert.match(
      functions,
      /\$email\s+= '' !== \$email_raw \? sanitize_email\( \$email_raw \) : '';/,
    )
  })

  it('does not require an email in the legacy embed either', () => {
    assert.doesNotMatch(embedForm, /id="afc-email"[^>]*required="required"/)
    assert.match(embedForm, /Email <span>\(optional\)<\/span>/)
    assert.match(embedForm, /value="post_tertiary"/)
    assert.doesNotMatch(embedForm, /value="postgraduate"/)
    assert.doesNotMatch(embedForm, /value="unspecified"/)
  })

  it('keeps ticket copy accurate when no email was supplied', () => {
    assert.match(registrationJs, /Not provided — ticket shown on confirmation/)
    assert.match(
      registrationJs,
      /confirmEmail\.textContent = emailValue \|\| 'your confirmation page'/,
    )
    assert.match(
      confirmationPattern,
      /If you gave an email address, watch for your confirmation email/,
    )
    assert.match(confirmationPattern, /if you gave an email address/i)
  })

  it('skips the email-based ownership panel when no email was entered', () => {
    assert.match(lookupJs, /if \(!email\) \{\s*openForm\('returning'\)/)
    assert.match(lookupJs, /Email is optional for this event/)
    assert.match(profileJs, /showStaffPortalAlert/)
    assert.match(profileJs, /account_exists_contact_office/)
    assert.match(confirmationJs, /params\.get\('passwordlink'\) === '1'/)
    assert.doesNotMatch(confirmationJs, /params\.urlParams/)
  })
})

describe('portal membership + event route', () => {
  it('makes membership schema email optional (phone remains required)', () => {
    assert.match(
      membership,
      /email: z\.preprocess\(\s*\(value\) => \(value === '' \|\| value === null \? undefined : value\),\s*z\.string\(\)\.trim\(\)\.email\(\)\.max\(255\)\.optional\(\),\s*\)/,
    )
    assert.match(membership, /phone: z\.string\(\)\.trim\(\)\.min\(7\)\.max\(40\)/)
  })

  it('matches an existing person by phone when email is omitted, preserving stored email', () => {
    assert.match(membership, /\(!email \|\| normalizeEmail\(row\.email\) === email\)/)
    assert.match(
      membership,
      /email: email \|\| \(typeof stored\.email === 'string' \? stored\.email : null\)/,
    )
    assert.match(membership, /email: email \|\| null/)
    assert.match(
      membership,
      /first_name: form\.first_name,\s*last_name: form\.last_name,\s*gender: form\.gender,\s*email: email \|\| null/,
    )
  })

  it('creates no member account or welcome mail without an email', () => {
    assert.match(
      membership,
      /if \(!password \|\| !email\) return \{ created: false, exists: false \}/,
    )
    assert.match(
      membership,
      /if \(!created \|\| !email \|\| !memberMailTransportConfigured\(\)\) return/,
    )
  })

  it('does not block event registration because a phone-only member has no email', () => {
    assert.match(
      registerRoute,
      /missingProfileFields\(person\.data, \{ requireEmail: false \}\)/,
    )
    assert.match(profileCompleteness, /requireEmail\?: boolean/)
  })

  it('keeps email required for ordinary member-profile completion', () => {
    const row = {
      first_name: 'Ada',
      last_name: 'Obi',
      gender: 'female',
      date_of_birth: '1990-01-01',
      phone: '+2348012345678',
      address_house_number: '12',
      address_street: 'Church St',
      address_lga: 'Ifo',
      address_city: 'Ota',
      address_state: 'Ogun',
      address_country: 'Nigeria',
    }
    assert.ok(
      missingProfileFields(row).some((field) => field.key === 'email'),
      'member profile completeness still asks for email',
    )
    assert.equal(isProfileComplete(row), false)
    assert.deepEqual(missingProfileFields(row, { requireEmail: false }), [])
    assert.equal(isProfileComplete(row, { requireEmail: false }), true)
  })
})
