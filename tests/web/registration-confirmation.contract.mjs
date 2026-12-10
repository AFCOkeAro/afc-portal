/**
 * AFC-1286 contract tests — registration confirmation hook.
 *
 * Pure node:test, no dependencies. Node's type stripping lets the test
 * import the real TypeScript module, so these assertions pin the hook half
 * of AFC-1286 rather than a mirror of it:
 *  1. The receipt carries the ticket code, event details, status line, and
 *     guardian copy for minors — and never medical/allergy detail.
 *  2. Recipient resolution prefers the registrant, falls back to the
 *     guardian for minors, and skips (never errors) with no contact.
 *  3. Stubbed transports record instead of sending, with no secrets, no
 *     network, no PII in logs; metrics count attempted/sent/failed/skipped.
 *  4. The register route wires the hook after a successful create and is
 *     best-effort: a send failure can never turn a good registration into
 *     a 500.
 *
 * Run: node --test tests/web/registration-confirmation.contract.mjs
 *
 * Verify manually (stub transport, no secrets):
 *  1. node --test tests/web/registration-confirmation.contract.mjs
 *  2. POST /api/register against dev with NUXT_DIRECTUS_PUBLIC_TOKEN set;
 *     the JSON gains `confirmation: 'sent'|'skipped'|'failed'` and the
 *     server log carries one `registration_confirmation` line with the
 *     registration id, channel, outcome and reason — no email, phone,
 *     name, ticket code, or message text.
 *  3. Production swap: replace the stub transport's `send` with Resend
 *     (free tier) or Postmark SMTP behind EMAIL_SMTP_* (send-only key via
 *     the Paperclip secret flow). Rules above stay untouched.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

// AFC-1307a: this module now imports ./ticket-delivery and
// ./whatsapp-transport extensionless (Nuxt-idiomatic); the hook maps them
// so the real module resolves under Node type stripping.
register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const {
  buildConfirmationEmail,
  buildConfirmationSms,
  resolveConfirmationRecipients,
  sendRegistrationConfirmation,
  formatConfirmationLog,
  confirmationMetrics,
  resetConfirmationMetrics,
  resetConfirmationStubs,
  stubConfirmationEmail,
  stubConfirmationSms,
  escapeConfirmationHtml,
  isMinorConfirmation,
} = await import('../../apps/web/server/utils/registration-confirmation.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

const HELPER = 'apps/web/server/utils/registration-confirmation.ts'
const ROUTE = 'apps/web/server/api/register.post.ts'

const baseInput = (overrides = {}) => ({
  registrationId: 'reg-1',
  registrantFirstName: 'Ada',
  eventTitle: 'Youth Summit',
  eventStartAt: '2026-12-12T09:00:00.000Z',
  eventLocation: 'Main Auditorium',
  ticketCode: 'YS-ABC123',
  registrationStatus: 'pending',
  ageGroup: 'adult',
  guardianName: null,
  ...overrides,
})

describe('receipt content: ticket, event, status, guardian copy', () => {
  it('carries the ticket code, event title/date/venue and status line', () => {
    const email = buildConfirmationEmail(baseInput())
    assert.match(email.subject, /Youth Summit/)
    assert.match(email.subject, /YS-ABC123/)
    assert.match(email.text, /Ticket code: YS-ABC123/)
    assert.match(email.text, /Youth Summit/)
    assert.match(email.text, /2026-12-12/)
    assert.match(email.text, /Main Auditorium/)
    assert.match(email.text, /welcome desk/)
  })

  it('words the waitlist status honestly instead of promising a place', () => {
    const email = buildConfirmationEmail(baseInput({ registrationStatus: 'waitlisted' }))
    assert.match(email.text, /waitlist/)
    assert.match(email.subject, /YS-ABC123/)
  })

  it('adds the guardian paragraph for child, teen and unknown age groups only', () => {
    for (const group of ['child', 'teen', 'unknown']) {
      const email = buildConfirmationEmail(
        baseInput({ ageGroup: group, guardianName: 'Mama Ada' }),
      )
      assert.match(email.text, /guardian/i, `guardian copy for ${group}`)
    }
    for (const group of ['adult', 'youth']) {
      const email = buildConfirmationEmail(baseInput({ ageGroup: group }))
      assert.doesNotMatch(email.text, /guardian/i, `no guardian copy for ${group}`)
    }
  })

  it('never carries medical, allergy or emergency detail', () => {
    const src = codeOf(HELPER)
    assert.doesNotMatch(src, /medical_notes/)
    assert.doesNotMatch(src, /allergies/)
    assert.doesNotMatch(src, /emergency_contact/)
  })

  it('escapes user input in the HTML body', () => {
    assert.equal(
      escapeConfirmationHtml('<script>"x"&\'y\'</script>'),
      '&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;',
    )
    const email = buildConfirmationEmail(
      baseInput({ registrantFirstName: '<Ada>', eventTitle: 'A&B' }),
    )
    assert.doesNotMatch(email.html, /<Ada>/)
    assert.match(email.html, /A&amp;B/)
  })

  it('the SMS text carries ticket + date in one short message', () => {
    const sms = buildConfirmationSms(baseInput({ ageGroup: 'teen' }))
    assert.match(sms, /YS-ABC123/)
    assert.match(sms, /Youth Summit/)
    assert.match(sms, /Guardian/)
    assert.ok(sms.length <= 480, `sms fits one message part (${sms.length})`)
  })

  it('isMinorConfirmation treats unknown and youth as minor (safe default)', () => {
    assert.equal(isMinorConfirmation('child'), true)
    assert.equal(isMinorConfirmation('teen'), true)
    assert.equal(isMinorConfirmation('youth'), true)
    assert.equal(isMinorConfirmation('unknown'), true)
    assert.equal(isMinorConfirmation('adult'), false)
  })
})

describe('recipient resolution: registrant first, guardian fallback, skip without error', () => {
  it('prefers the registrant email and phone', () => {
    const r = resolveConfirmationRecipients({
      email: 'ada@example.ng',
      phone: '08031234567',
      guardian_email: 'mama@example.ng',
      age_group: 'teen',
    })
    assert.equal(r.emailTo, 'ada@example.ng')
    assert.equal(r.smsTo, '08031234567')
    assert.equal(r.skipReason, null)
  })

  it('falls back to the guardian contact for a minor', () => {
    const r = resolveConfirmationRecipients({
      email: '',
      phone: '',
      guardian_email: 'mama@example.ng',
      guardian_phone: '08039876543',
      age_group: 'child',
    })
    assert.equal(r.emailTo, 'mama@example.ng')
    assert.equal(r.smsTo, '08039876543')
    assert.equal(r.skipReason, null)
  })

  it('never falls back to the guardian contact for an adult', () => {
    const r = resolveConfirmationRecipients({
      email: '',
      guardian_email: 'someone@example.ng',
      age_group: 'adult',
    })
    assert.equal(r.emailTo, null)
    assert.equal(r.skipReason, 'no_recipient')
  })

  it('rejects malformed addresses instead of sending into the void', () => {
    const r = resolveConfirmationRecipients({ email: 'not-an-email', age_group: 'adult' })
    assert.equal(r.emailTo, null)
    assert.equal(r.skipReason, 'no_recipient')
  })
})

describe('stub transport + observability: records, counts, redacts', () => {
  it('records instead of sending, with no secrets or network', () => {
    const src = codeOf(HELPER)
    assert.doesNotMatch(src, /fetch\(|axios|process\.env|apiKey|Authorization/)
    assert.doesNotMatch(src, /https?:\/\//)
    assert.match(src, /providerReference: `stub:/)
  })

  it('sends through the stub and counts the attempt', async () => {
    resetConfirmationStubs()
    resetConfirmationMetrics()
    const out = await sendRegistrationConfirmation({
      recipients: { emailTo: 'ada@example.ng', smsTo: null, skipReason: null },
      email: buildConfirmationEmail(baseInput()),
      smsText: buildConfirmationSms(baseInput()),
      registrationId: 'reg-1',
      log: () => {},
    })
    assert.equal(out.confirmation, 'sent')
    assert.equal(stubConfirmationEmail.sent.length, 1)
    assert.equal(confirmationMetrics.sent, 1)
    assert.equal(confirmationMetrics.attempted, 1)
  })

  it('skips without error when no recipient exists, and counts the skip', async () => {
    resetConfirmationMetrics()
    const lines = []
    const out = await sendRegistrationConfirmation({
      recipients: { emailTo: null, smsTo: null, skipReason: 'no_recipient' },
      email: buildConfirmationEmail(baseInput()),
      smsText: buildConfirmationSms(baseInput()),
      registrationId: 'reg-2',
      log: (line) => lines.push(line),
    })
    assert.equal(out.confirmation, 'skipped')
    assert.equal(confirmationMetrics.skipped, 1)
    assert.match(lines[0], /"outcome":"skipped"/)
  })

  it('a transport failure answers failed and never throws', async () => {
    resetConfirmationMetrics()
    resetConfirmationStubs()
    const failing = {
      channel: 'email',
      sent: [],
      send: (_request) => Promise.reject(new Error('smtp down for ada@example.ng')),
    }
    const lines = []
    const out = await sendRegistrationConfirmation({
      recipients: { emailTo: 'ada@example.ng', smsTo: null, skipReason: null },
      email: buildConfirmationEmail(baseInput()),
      smsText: buildConfirmationSms(baseInput()),
      registrationId: 'reg-3',
      log: (line) => lines.push(line),
      transports: { email: failing },
    })
    assert.equal(out.confirmation, 'failed')
    assert.equal(confirmationMetrics.failed, 1)
    assert.equal(stubConfirmationEmail.sent.length, 0)
    // The emitted line keeps the shape, never the provider's error text
    // (which echoes the address).
    assert.match(lines[0], /"outcome":"failed"/)
    assert.match(lines[0], /"reason":"send_failed"/)
    assert.doesNotMatch(lines[0], /ada@example/)
  })

  it('the log line carries ids and outcome only — never PII', () => {
    const line = formatConfirmationLog({
      registrationId: 'reg-9',
      channel: 'email',
      outcome: 'sent',
      reason: null,
    })
    const parsed = JSON.parse(line)
    assert.equal(parsed.event, 'registration_confirmation')
    assert.equal(parsed.registration_id, 'reg-9')
    assert.deepEqual(Object.keys(parsed).sort(), [
      'channel',
      'event',
      'outcome',
      'reason',
      'registration_id',
    ])
    assert.doesNotMatch(line, /ada@example|0803|Ada|YS-ABC123|Ticket/i)
  })

  it('provider error text never reaches the log reason', async () => {
    // sendRegistrationConfirmation maps any thrown error to reason
    // 'send_failed' in the emitted line; only the returned reason carries
    // the (truncated) message for the route field.
    const src = read(HELPER)
    assert.match(src, /reason: 'send_failed'/)
  })
})

describe('register route: hook wired after create, best-effort always', () => {
  const src = codeOf(ROUTE)

  it('calls the confirmation hook with ticket + event + form after create', () => {
    assert.match(src, /sendRegistrationConfirmation\(/)
    assert.match(src, /buildConfirmationEmail\(/)
    assert.match(src, /buildConfirmationSms\(/)
    assert.match(src, /resolveConfirmationRecipients\(form\)/)
  })

  it('loads the event title/date/venue for the receipt through the public role', () => {
    assert.match(src, /'title'/)
    assert.match(src, /'start_at'/)
    assert.match(src, /'location'/)
  })

  it('reports the outcome in a confirmation field instead of failing the registration', () => {
    assert.match(src, /confirmation/)
    assert.match(read(ROUTE), /never throws/)
  })
})

describe('scope: transactional only, no Mautic, SMS deferred honestly', () => {
  it('states the in-app scope and the provider recommendation in code', () => {
    const src = read(HELPER)
    assert.match(src, /TRANSACTIONAL ONLY/)
    assert.match(src, /Resend/)
    assert.match(src, /Postmark/)
    assert.match(src, /Termii/)
  })

  it('the Flow spec owns delivery later with dedupe, not double sends', () => {
    const flow = read('services/directus/flows/registration_confirmation.json')
    assert.match(flow, /registration:\{registration_id\}/)
    assert.match(flow, /TRANSACTIONAL ONLY/)
  })
})
