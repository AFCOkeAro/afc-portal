/**
 * AFC-1476 Dec 2026 batch 45 contract:
 * - WordPress one-action registration submits membership then event.
 * - On a partial existing-member 409, step 1 already redeemed the one-use
 *   Turnstile token; it returns a short-lived signed receipt bound to the same
 *   email/phone so step 2 can skip a second Cloudflare verification instead of
 *   resending the spent token and failing as timeout-or-duplicate.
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

describe('WordPress registration Turnstile receipt after partial-match 409', () => {
  it('ships a signed, contact-bound, expiring Turnstile receipt util', () => {
    const rel = 'apps/web/server/utils/turnstile-receipt.ts'
    assert.ok(existsSync(path.join(root, rel)))
    const src = codeOf(rel)
    assert.match(src, /export interface TurnstileReceipt/)
    assert.match(src, /purpose: 'turnstile'/)
    assert.match(src, /createHmac\('sha256', secret\)/)
    assert.match(src, /timingSafeEqual/)
    assert.match(src, /signTurnstileReceipt/)
    assert.match(src, /verifyTurnstileReceipt/)
    assert.match(src, /email: normalizeEmail\(email\)/)
    assert.match(src, /phone: normalizePhone\(phone\)/)
    assert.match(src, /claim\.exp < Date\.now\(\)/)
    assert.match(src, /claim\.email === normalizeEmail\(email\)/)
    assert.match(src, /claim\.phone === normalizePhone\(phone\)/)
    assert.match(src, /membershipTokenSecret/)
  })

  it('membership 409 returns the receipt after verifying the human token', () => {
    const src = codeOf('apps/web/server/api/public/membership.post.ts')
    assert.match(
      src,
      /import \{ signTurnstileReceipt \} from '\.\.\/\.\.\/utils\/turnstile-receipt'/,
    )
    assert.match(
      src,
      /code: 'membership_exists',[\s\S]*?turnstile_receipt: signTurnstileReceipt\(event, email, phone\)/,
    )
    const verifyIdx = src.indexOf('await verifyTurnstile(event, rawBody)')
    const receiptIdx = src.indexOf('signTurnstileReceipt(event, email, phone)')
    assert.ok(
      verifyIdx > -1 && receiptIdx > verifyIdx,
      'receipt is minted after verification',
    )
  })

  it('register accepts the receipt only when bound to the same contact', () => {
    const src = codeOf('apps/web/server/api/register.post.ts')
    assert.match(
      src,
      /import \{ verifyTurnstileReceipt \} from '\.\.\/utils\/turnstile-receipt'/,
    )
    assert.match(
      src,
      /verifyTurnstileReceipt\(\s*event,\s*rawBody\.turnstile_receipt,\s*form\.email \?\? '',\s*form\.phone \?\? '',\s*\)/,
    )
    assert.match(
      src,
      /if \(!receiptOk\) \{[\s\S]*?verifyTurnstileIfConfigured\(event, rawBody, 'register'\)/,
    )
  })

  it('WordPress forwards the receipt on the event call after a 409', () => {
    const fn = read('services/wp/theme/afc-pathway-child/functions.php')
    assert.match(fn, /\$turnstile_receipt = '';/)
    assert.match(fn, /\$membership_body\['data'\]\['turnstile_receipt'\]/)
    assert.match(
      fn,
      /afc_registration_membership_exists_continue receipt=' \. \( '' !== \$turnstile_receipt \? '1' : '0' \)/,
    )
    assert.match(
      fn,
      /if \( '' !== \$turnstile_receipt \) \{\s*\$event_payload\['turnstile_receipt'\] = \$turnstile_receipt;/,
    )
    assert.doesNotMatch(fn, /error_log\([^)]*\$email|error_log\([^)]*\$phone/)
  })
})
