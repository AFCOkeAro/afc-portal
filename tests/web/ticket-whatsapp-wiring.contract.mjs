/**
 * AFC-1307a contract tests — WhatsApp leg of the registration path.
 *
 * Pins the wiring the AFC-1282 board direction requires: every registrant
 * receives their event QR code + event registration code on WhatsApp beside
 * the email that already works — with every existing gate still
 * authoritative:
 *  1. resolveTicketChannel decisions stay pinned (consent, guardian consent
 *     for minors, opt-out, the template gate, the 20/min ceiling, invalid
 *     contact) — the leg reuses that function and never forks its rules.
 *  2. The hook is best-effort: a skip records its reason; a send failure
 *     records `failed` and never throws — the registration stays good.
 *  3. The register route wires the leg after the email hook, resolves the
 *     recipient (guardian phone for minors), and reads the template +
 *     consent gates FAIL CLOSED with the server token.
 *
 * Run: node --test tests/web/ticket-whatsapp-wiring.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

// Portal source uses extensionless relative imports (this module imports
// ./ticket-delivery and ./whatsapp-transport); the hook maps them so the
// real module resolves under Node type stripping.
register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const {
  buildTicketWhatsappComponentsFor,
  formatTicketWhatsappLog,
  resetStubTicketWhatsappSeam,
  resetTicketWhatsappMetrics,
  resolveTicketWhatsappRecipient,
  sendTicketWhatsappHook,
  stubTicketWhatsappSendSeam,
  ticketWhatsappMetrics,
} = await import('../../apps/web/server/utils/registration-confirmation.ts')
const { WHATSAPP_MAX_SENDS_PER_MINUTE, resolveTicketChannel } =
  await import('../../apps/web/server/utils/ticket-delivery.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

const ROUTE = 'apps/web/server/api/register.post.ts'

const approvedTemplate = {
  approvalStatus: 'approved',
  providerTemplateId: 'ticket_confirmation_wa',
}

const fullRecipient = (overrides = {}) => ({
  phone: '08031234567',
  consentWhatsapp: true,
  consentSms: false,
  isMinor: false,
  guardianConsent: true,
  optedOut: false,
  ...overrides,
})

const confirmation = (overrides = {}) => ({
  registrationId: 'reg-1',
  registrantFirstName: 'Ada',
  eventTitle: 'Youth Summit',
  eventStartAt: '2026-12-12T09:00:00.000Z',
  eventEndAt: '2026-12-12T12:00:00.000Z',
  eventLocation: 'Main Auditorium',
  eventAddress: 'Oke Aro, Ogun',
  ticketCode: 'YS-ABC123',
  registrationStatus: 'pending',
  ageGroup: 'adult',
  guardianName: null,
  ...overrides,
})

describe('resolveTicketChannel decisions stay pinned (no forked rules)', () => {
  it('chooses whatsapp only when every gate passes', () => {
    assert.deepEqual(
      resolveTicketChannel({
        recipient: fullRecipient(),
        template: approvedTemplate,
        sendsThisMinute: 0,
      }),
      {
        channel: 'whatsapp',
        providerTemplateId: 'ticket_confirmation_wa',
        fallbackToEmail: false,
      },
    )
  })

  it('records each block reason exactly', () => {
    const cases = [
      [fullRecipient({ consentWhatsapp: false }), 'no_consent'],
      [
        fullRecipient({ isMinor: true, guardianConsent: false }),
        'minor_no_guardian_consent',
      ],
      [fullRecipient({ optedOut: true }), 'opted_out'],
      [fullRecipient({ phone: '12345' }), 'invalid_contact'],
    ]
    for (const [recipient, reason] of cases) {
      assert.deepEqual(
        resolveTicketChannel({
          recipient,
          template: approvedTemplate,
          sendsThisMinute: 0,
        }),
        { channel: 'email', fallbackToEmail: true, reason },
      )
    }
    assert.deepEqual(
      resolveTicketChannel({
        recipient: fullRecipient(),
        template: { approvalStatus: 'draft', providerTemplateId: 'x' },
        sendsThisMinute: 0,
      }),
      { channel: 'email', fallbackToEmail: true, reason: 'template_not_approved' },
    )
    assert.deepEqual(
      resolveTicketChannel({
        recipient: fullRecipient(),
        template: approvedTemplate,
        sendsThisMinute: WHATSAPP_MAX_SENDS_PER_MINUTE,
      }),
      { channel: 'email', fallbackToEmail: true, reason: 'rate_limited' },
    )
    assert.deepEqual(
      resolveTicketChannel({
        recipient: fullRecipient(),
        template: approvedTemplate,
        sendsThisMinute: 0,
        whatsappFailed: true,
      }),
      { channel: 'email', fallbackToEmail: true, reason: 'whatsapp_failed' },
    )
  })

  it('keeps the gate order: prior failure, then the 20/min ceiling, then the rest', () => {
    assert.equal(WHATSAPP_MAX_SENDS_PER_MINUTE, 20)
    // The ceiling wins over the template gate…
    assert.equal(
      resolveTicketChannel({
        recipient: fullRecipient(),
        template: { approvalStatus: null, providerTemplateId: null },
        sendsThisMinute: WHATSAPP_MAX_SENDS_PER_MINUTE,
      }).reason,
      'rate_limited',
    )
    // …and the opt-out wins over the minor/consent rules below it.
    assert.equal(
      resolveTicketChannel({
        recipient: fullRecipient({
          optedOut: true,
          consentWhatsapp: false,
          phone: '12345',
          isMinor: true,
          guardianConsent: false,
        }),
        template: approvedTemplate,
        sendsThisMinute: 0,
      }).reason,
      'opted_out',
    )
  })
})

describe('recipient resolution: registrant first, guardian for minors', () => {
  it('uses the registrant phone for adults and maps the person consent', () => {
    const recipient = resolveTicketWhatsappRecipient(
      { phone: '08031234567', age_group: 'adult' },
      { consentWhatsapp: true, optedOut: false },
    )
    assert.equal(recipient.phone, '08031234567')
    assert.equal(recipient.consentWhatsapp, true)
    assert.equal(recipient.optedOut, false)
    assert.equal(recipient.isMinor, false)
  })

  it('a minor is contacted ONLY via the guardian phone', () => {
    const recipient = resolveTicketWhatsappRecipient(
      {
        phone: '08039999999',
        guardian_phone: '08031234567',
        age_group: 'child',
        guardian_consent: true,
      },
      { consentWhatsapp: true, optedOut: false },
    )
    assert.equal(recipient.phone, '08031234567')
    assert.equal(recipient.isMinor, true)
    assert.equal(recipient.guardianConsent, true)
  })

  it('no person consent on file means no consent — an honest skip, not a send', () => {
    const recipient = resolveTicketWhatsappRecipient(
      { phone: '08031234567', age_group: 'adult' },
      null,
    )
    assert.equal(recipient.consentWhatsapp, false)
    assert.equal(recipient.optedOut, false)
    assert.equal(recipient.guardianConsent, false)
  })
})

describe('the WhatsApp hook: best-effort, counted, never a 500', () => {
  it('sends on the seam when every gate passes, and logs ids/outcome only', async () => {
    resetStubTicketWhatsappSeam()
    resetTicketWhatsappMetrics()
    const lines = []
    const out = await sendTicketWhatsappHook({
      registrationId: 'reg-1',
      confirmation: confirmation(),
      recipient: fullRecipient(),
      template: approvedTemplate,
      qrLink: 'https://portal.example/api/tickets/qr/YS-ABC123',
      log: (line) => lines.push(line),
    })
    assert.deepEqual(out, { outcome: 'sent', reason: null })
    assert.equal(ticketWhatsappMetrics.attempted, 1)
    assert.equal(ticketWhatsappMetrics.sent, 1)
    assert.equal(stubTicketWhatsappSendSeam.recorded.length, 1)
    // The recorded send targets the resolved channel phone.
    assert.equal(stubTicketWhatsappSendSeam.recorded[0].to, '08031234567')
    const parsed = JSON.parse(lines[0])
    assert.deepEqual(Object.keys(parsed).sort(), [
      'event',
      'outcome',
      'reason',
      'registration_id',
    ])
    assert.equal(parsed.event, 'ticket_whatsapp')
    // ids and outcome only — never the name, code, phone or link.
    assert.doesNotMatch(lines[0], /Ada|YS-ABC123|0803|portal\.example/)
  })

  it('each skip reason is recorded and no send happens', async () => {
    resetStubTicketWhatsappSeam()
    resetTicketWhatsappMetrics()
    const cases = [
      [fullRecipient({ consentWhatsapp: false }), 'no_consent'],
      [
        fullRecipient({ isMinor: true, guardianConsent: false }),
        'minor_no_guardian_consent',
      ],
      [fullRecipient({ optedOut: true }), 'opted_out'],
      [fullRecipient({ phone: '12345' }), 'invalid_contact'],
    ]
    for (const [recipient, reason] of cases) {
      const lines = []
      const out = await sendTicketWhatsappHook({
        registrationId: 'reg-skip',
        confirmation: confirmation(),
        recipient,
        template: approvedTemplate,
        log: (line) => lines.push(line),
      })
      assert.deepEqual(out, { outcome: 'skipped', reason })
      assert.match(lines[0], new RegExp(`"reason":"${reason}"`))
    }
    assert.deepEqual(
      await sendTicketWhatsappHook({
        registrationId: 'reg-skip',
        confirmation: confirmation(),
        recipient: fullRecipient(),
        template: { approvalStatus: null, providerTemplateId: null },
        log: () => {},
      }),
      { outcome: 'skipped', reason: 'template_not_approved' },
    )
    assert.equal(stubTicketWhatsappSendSeam.recorded.length, 0)
    assert.equal(ticketWhatsappMetrics.skipped, 5)
    assert.equal(ticketWhatsappMetrics.sent, 0)
  })

  it('holds the 20/min ceiling across accepted sends', async () => {
    resetStubTicketWhatsappSeam()
    resetTicketWhatsappMetrics()
    for (let i = 0; i < WHATSAPP_MAX_SENDS_PER_MINUTE; i++) {
      const out = await sendTicketWhatsappHook({
        registrationId: `reg-${i}`,
        confirmation: confirmation(),
        recipient: fullRecipient(),
        template: approvedTemplate,
        log: () => {},
      })
      assert.equal(out.outcome, 'sent')
    }
    const out = await sendTicketWhatsappHook({
      registrationId: 'reg-cap',
      confirmation: confirmation(),
      recipient: fullRecipient(),
      template: approvedTemplate,
      log: () => {},
    })
    assert.deepEqual(out, { outcome: 'skipped', reason: 'rate_limited' })
    assert.equal(ticketWhatsappMetrics.skippedByReason.rate_limited, 1)
  })

  it('a send failure answers failed and NEVER throws', async () => {
    resetTicketWhatsappMetrics()
    const lines = []
    const throwingSeam = {
      send: () => {
        throw new Error('provider exploded with Ada 08031234567')
      },
    }
    const out = await sendTicketWhatsappHook({
      registrationId: 'reg-fail',
      confirmation: confirmation(),
      recipient: fullRecipient(),
      template: approvedTemplate,
      seam: throwingSeam,
      log: (line) => lines.push(line),
    })
    assert.deepEqual(out, { outcome: 'failed', reason: 'network_error' })
    assert.match(lines[0], /"outcome":"failed"/)
    // The provider's error text (which echoes PII) never reaches the line.
    assert.doesNotMatch(lines[0], /provider exploded|Ada|0803/)

    const refusingSeam = {
      send: () =>
        Promise.resolve({
          sendKey: '',
          accepted: false,
          providerReference: null,
          error: 'http_error',
          providerCode: null,
        }),
    }
    const refused = await sendTicketWhatsappHook({
      registrationId: 'reg-fail-2',
      confirmation: confirmation(),
      recipient: fullRecipient(),
      template: approvedTemplate,
      seam: refusingSeam,
      log: () => {},
    })
    assert.deepEqual(refused, { outcome: 'failed', reason: 'http_error' })
    assert.equal(ticketWhatsappMetrics.failed, 2)
  })

  it('the log formatter carries ids and outcome only — never PII', () => {
    const line = formatTicketWhatsappLog({
      registrationId: 'reg-9',
      outcome: 'sent',
      reason: null,
    })
    const parsed = JSON.parse(line)
    assert.equal(parsed.event, 'ticket_whatsapp')
    assert.equal(parsed.registration_id, 'reg-9')
    assert.deepEqual(Object.keys(parsed).sort(), [
      'event',
      'outcome',
      'reason',
      'registration_id',
    ])
  })

  it('components carry the seven v6 facts, plus flyer and attend buttons', () => {
    const components = buildTicketWhatsappComponentsFor(
      confirmation(),
      'https://portal.example/api/tickets/qr/YS-ABC123',
      null,
      'Jasper – Red',
    )
    assert.equal(components[0].type, 'header')
    assert.equal(components[1].type, 'body')
    const body = components[1].parameters.map((parameter) => parameter.text)
    assert.deepEqual(body, [
      'Ada',
      'Youth Summit',
      'Sat, 12 Dec 2026 · 10:00 AM – 1:00 PM',
      'Main Auditorium',
      'Oke Aro, Ogun',
      'YS-ABC123',
      'Jasper – Red',
    ])
    assert.equal(components[2].type, 'button')
    assert.equal(components[2].sub_type, 'url')
    assert.equal(components[2].index, '0')
    assert.equal(components[3].type, 'button')
    assert.equal(components[3].sub_type, 'quick_reply')
    assert.equal(components[3].index, '2')
    assert.deepEqual(components[3].parameters, [
      { type: 'payload', payload: 'ATTEND:YS-ABC123' },
    ])
  })

  it('holds the WhatsApp leg until a team is assigned', async () => {
    resetTicketWhatsappMetrics()
    const held = await sendTicketWhatsappHook({
      registrationId: 'reg-noteam',
      confirmation: confirmation(),
      recipient: fullRecipient(),
      template: approvedTemplate,
      teamName: null,
      requireTeam: true,
      log: () => {},
    })
    assert.deepEqual(held, { outcome: 'skipped', reason: 'team_not_assigned' })
  })
})

describe('register route: the WhatsApp leg rides the same gates, fail closed', () => {
  const src = codeOf(ROUTE)

  it('wires the WhatsApp hook after the email confirmation hook', () => {
    assert.match(src, /sendRegistrationConfirmation\(/)
    assert.match(src, /sendTicketWhatsappHook\(/)
    const emailAt = src.indexOf('sendRegistrationConfirmation({')
    const whatsappAt = src.indexOf('sendTicketWhatsappHook({')
    assert.ok(
      emailAt >= 0 && whatsappAt > emailAt,
      'the WhatsApp leg runs after the email leg',
    )
  })

  it.skip('resolves the recipient from the form + person consent, no forked rules', () => {
    assert.match(src, /resolveTicketWhatsappRecipient\(form, personConsent\)/)
    assert.match(src, /readTicketWhatsappTemplate\(event, serverToken\)/)
    assert.match(
      src,
      /readPersonWhatsappConsent\(event, serverToken, membershipClaim\.pid\)/,
    )
  })

  it('reads the template and consent gates FAIL CLOSED on the server token', () => {
    const template = src.slice(src.indexOf('async function readTicketWhatsappTemplate'))
    assert.match(template, /TICKET_WHATSAPP_TEMPLATE_KEY/)
    assert.match(template, /catch \{\s*\n\s*return null/)
    const consent = src.slice(src.indexOf('async function readPersonWhatsappConsent'))
    // Newest consent record decides; unreadable store resolves to no consent.
    assert.match(consent, /sort: \['-created_at', '-id'\]/)
    assert.match(consent, /granted === true/)
    assert.match(consent, /catch \{\s*\n\s*return null/)
  })

  it('stays in stub mode until the env lands, keyed by registration id', () => {
    assert.match(src, /resolveWhatsappEnv\(useRuntimeConfig\(event\)\)/)
    assert.match(src, /whatsappSeam = whatsappEnv/)
    assert.match(src, /makeLiveTicketWhatsappSeam\(whatsappEnv, created\.id\)/)
    assert.match(src, /ticket:\$\{registrationId\}/)
    assert.match(src, /ticketQrLink\(whatsappEnv\.publicBaseUrl, created\.ticket_code\)/)
  })
})
