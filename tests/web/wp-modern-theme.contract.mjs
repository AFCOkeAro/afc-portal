/**
 * AFC-1300 WordPress theme contract.
 *
 * The public home and event pages are rendered from two PHP patterns, loaded
 * only on those pages. This test guards the pieces that are easy to lose in a
 * later theme edit:
 *  - the page templates still point at the modern patterns;
 *  - the patterns keep the approved sections and the live form fields;
 *  - the design layer is local (no Google Fonts) and the licence-free seals
 *    are present;
 *  - the two-step handler still forwards the health fields it collects.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const theme = path.join(root, 'services/wp/theme/afc-pathway-child')
const read = (file) => readFileSync(path.join(theme, file), 'utf8')

describe('modern WordPress public theme', () => {
  it('points the home and event templates at the modern patterns', () => {
    assert.match(read('templates/page-home.html'), /afc-pathway-child\/modern-home/)
    assert.match(
      read('templates/page-ystc26.html'),
      /afc-pathway-child\/modern-registration/,
    )
  })

  it('keeps the approved landing sections and production copy', () => {
    const home = read('patterns/modern-home.php')
    for (const id of ['services', 'about', 'ystc26', 'ministries', 'new-here']) {
      assert.match(home, new RegExp(`id=["']${id}["']`), `missing #${id}`)
    }
    assert.match(home, /Come and worship with us/)
    assert.match(home, /PATHWAY/)
    assert.doesNotMatch(
      home,
      /mockup-banner|Mockup — board review|Photograph · to be supplied|Shot direction/,
    )
  })

  it('keeps the two-step form, guardian path and health fields', () => {
    const form = read('patterns/modern-registration.php')
    assert.match(form, /id="afc-registration-form"/)
    assert.match(form, /data-afc-step="1"/)
    assert.match(form, /data-afc-step="2"/)
    assert.match(form, /id="afc-guardian-section"/)
    for (const field of [
      'first_name',
      'last_name',
      'email',
      'phone',
      'phone_country',
      'date_of_birth',
      'password',
      'branch_code',
      'guardian_name',
      'guardian_phone',
      'guardian_phone_country',
      'guardian_consent',
      'allergies',
      'medical_notes',
      'emergency_contact_name',
      'emergency_contact_phone',
      'emergency_contact_phone_country',
    ]) {
      assert.match(form, new RegExp(`name="${field}"`), `missing field ${field}`)
    }
  })

  it('ships a local design layer with no remote font host', () => {
    const css = read('assets/afc-modern.css')
    assert.match(css, /--afc-ink-900:\s*#090b19/i)
    assert.match(css, /\.site-header/)
    assert.match(css, /\.reg-layout/)
    assert.match(css, /\.afc-phone/)
    assert.doesNotMatch(css, /fonts\.googleapis\.com|fonts\.gstatic\.com/)
    for (const seal of [
      'afc-seal-jtlw.png',
      'afc-seal-apostolic-faith.png',
      'afc-seal-weca.png',
      'afc-seal-youth.png',
      'afc-seal-afcf.png',
      'afc-seal-afc4c.png',
    ]) {
      assert.ok(existsSync(path.join(theme, 'assets/img', seal)), `missing ${seal}`)
    }
  })

  it('loads the modern layer only on the two public pages and keeps the handler', () => {
    const functions = read('functions.php')
    assert.match(functions, /afc-modern\.css/)
    assert.match(functions, /is_front_page\(\)/)
    assert.match(functions, /is_page\(\s*'ystc26'\s*\)/)
    assert.match(functions, /'allergies'\s*=>\s*\$allergies/)
    assert.match(functions, /'medical_notes'\s*=>\s*\$medical_notes/)
    assert.match(functions, /'emergency_contact_name'\s*=>\s*\$emergency_name/)
    assert.match(functions, /'emergency_contact_phone'\s*=>\s*\$emergency_phone/)
    assert.match(functions, /function afc_combine_phone/)
    assert.match(functions, /function afc_phone_is_valid/)
  })

  it('submits to admin-post by attribute and retries a dropped submit once', () => {
    const js = read('assets/registration.js')
    // The hidden input named "action" shadows form.action (yields
    // "[object HTMLInputElement]" and every submit 404s): the attribute —
    // the real admin-post.php URL — must be read directly.
    assert.match(js, /form\.getAttribute\('action'\)/)
    assert.doesNotMatch(js, /fetch\(form\.action/)
    // Slow networks: deadline plus exactly one retry on transport failure
    // only; HTTP answers are never retried.
    assert.match(js, /AbortController/)
    assert.match(js, /attempts >= 2/)
    assert.match(js, /error instanceof TypeError/)
  })
})
