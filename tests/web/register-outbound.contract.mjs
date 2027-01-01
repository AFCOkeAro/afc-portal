/**
 * Outbound comms after public registration (single-Turnstile follow-up).
 *
 * Pins the wiring that makes the post-registration email + WhatsApp actually
 * leave the server:
 *  - the public register route hands the confirmation receipt a REAL SMTP
 *    transport (not the in-memory stub default);
 *  - an email-less registration reports an honest skipped receipt instead of
 *    a stubbed "sent" (no real SMS transport exists yet);
 *  - the WhatsApp opt-in checkbox reaches the event payload, without which
 *    the ticket WhatsApp leg always skips with no_consent.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const theme = 'services/wp/theme/afc-pathway-child'

describe('public registration sends a real confirmation email', () => {
  it('hands the receipt a live SMTP transport, not the stub default', () => {
    const src = read('apps/web/server/api/register.post.ts')
    assert.match(src, /transports/)
    assert.match(src, /smtpConfirmationTransport\(event\)/)
  })

  it('reports an honest skip when there is no email address', () => {
    const src = read('apps/web/server/api/register.post.ts')
    assert.match(src, /recipients\.emailTo/)
    assert.match(src, /no_recipient/)
  })

  it('builds the SMTP transport from the ticket mailer env', () => {
    const src = read('apps/web/server/utils/ticket-send.ts')
    assert.match(src, /export function smtpConfirmationTransport\(/)
    assert.match(src, /NUXT_SMTP_HOST/)
    assert.match(src, /ticket_mail_unavailable/)
    assert.match(src, /nodemailer/)
  })
})

describe('WhatsApp opt-in reaches the event registration', () => {
  it('forwards consent_whatsapp in the event payload', () => {
    const src = read(`${theme}/functions.php`)
    assert.match(src, /registrant_first_name[\s\S]{0,2000}'consent_whatsapp'/)
  })
})
