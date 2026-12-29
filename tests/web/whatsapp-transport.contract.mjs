/**
 * AFC-1307a contract tests — live WhatsApp transport (Meta Cloud API direct).
 *
 * Pure node:test, NO network: every provider call runs through an injected
 * fetch. Node's type stripping imports the real TypeScript module, so these
 * assertions pin the transport itself, not a mirror of it:
 *  1. Request shape matches the Meta Cloud API messages payload
 *     (messaging_product / recipient_type individual / to E.164 digits /
 *     type template; template name + language + components; image header
 *     by PUBLIC LINK only — the Cloud API accepts no inline image bytes).
 *  2. Stub mode when env unset: resolveWhatsappEnv is null and
 *     whatsappTransportFor hands back the recording stub — no fetch exists.
 *  3. Failure mapping: provider HTTP and network errors become structured
 *     results (accepted false, providerReference null, stable reason code),
 *     never a thrown error and never an echo of the provider payload
 *     (Meta error bodies can carry the recipient and message preview).
 *  4. The campaign contract holds: the live transport satisfies the tick's
 *     StubTransport seam, so the Slice 3 swap needed zero rule changes.
 *
 * Run: node --test tests/web/whatsapp-transport.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

// Portal source uses extensionless relative imports (this module imports
// ./campaign-tick); the hook maps them so the real module resolves under
// Node type stripping.
register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const {
  WHATSAPP_API_VERSION_DEFAULT,
  WHATSAPP_TEMPLATE_LANG_DEFAULT,
  buildTicketWhatsappComponents,
  buildWhatsappTemplatePayload,
  formatWhatsappEventDate,
  makeLiveWhatsappTransport,
  resolveWhatsappEnv,
  sendTicketWhatsappTemplate,
  ticketQrLink,
  toE164Digits,
  whatsappMessagesUrl,
  whatsappTransportFor,
} = await import('../../apps/web/server/utils/whatsapp-transport.ts')
const { stubWhatsapp } = await import('../../apps/web/server/utils/campaign-tick.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const source = readFileSync(
  path.join(root, 'apps/web/server/utils/whatsapp-transport.ts'),
  'utf8',
)

/** Fixture env — dummy values only; no real credential ever appears here. */
const ENV = {
  token: 'test-token',
  phoneNumberId: 'test-phone-id',
  apiVersion: '21.0',
  templateNameTicket: 'ticket_confirmation_wa',
  templateNameDigest: 'group_digest_wa',
  templateLang: 'en_US',
  publicBaseUrl: 'https://portal.example',
}

const okFetch = (body) => async () => ({
  ok: true,
  status: 200,
  json: async () => body,
})

describe('env resolution: names only, stub mode when unset', () => {
  it('is null when token or phone-number id is absent (stub mode)', () => {
    assert.equal(resolveWhatsappEnv({}), null)
    assert.equal(resolveWhatsappEnv({ whatsappToken: 'x' }), null)
    assert.equal(resolveWhatsappEnv({ whatsappPhoneNumberId: 'x' }), null)
    assert.equal(
      resolveWhatsappEnv({ whatsappToken: '   ', whatsappPhoneNumberId: 'x' }),
      null,
    )
  })

  it('normalizes a numeric API version so Graph gets v27.0, not v27', () => {
    const env = resolveWhatsappEnv({
      whatsappToken: 't',
      whatsappPhoneNumberId: 'p',
      whatsappApiVersion: 27,
    })
    assert.equal(env.apiVersion, '27.0')
    assert.equal(whatsappMessagesUrl(env), 'https://graph.facebook.com/v27.0/p/messages')
  })

  it('pins the defaults the CTO ADR requires (version, language, no template)', () => {
    assert.equal(WHATSAPP_API_VERSION_DEFAULT, '21.0')
    assert.equal(WHATSAPP_TEMPLATE_LANG_DEFAULT, 'en_US')
    const env = resolveWhatsappEnv({ whatsappToken: 't', whatsappPhoneNumberId: 'p' })
    assert.equal(env.apiVersion, '21.0')
    assert.equal(env.templateLang, 'en_US')
    assert.equal(env.templateLangTicket, 'en_US')
    // Unapproved templates stay blank: a blank name is refused
    // (missing_template), never a forged send.
    assert.equal(env.templateNameTicket, '')
    assert.equal(env.templateNameDigest, '')
    assert.equal(env.publicBaseUrl, '')
  })

  it('resolves the ticket language separately, falling back to the shared one', () => {
    const fallback = resolveWhatsappEnv({
      whatsappToken: 't',
      whatsappPhoneNumberId: 'p',
    })
    assert.equal(fallback.templateLangTicket, 'en_US')
    const override = resolveWhatsappEnv({
      whatsappToken: 't',
      whatsappPhoneNumberId: 'p',
      whatsappTemplateLang: 'en_US',
      whatsappTemplateLangTicket: 'en',
    })
    assert.equal(override.templateLang, 'en_US')
    assert.equal(override.templateLangTicket, 'en')
  })

  it('reads the public base URL from public.siteUrl and trims trailing slashes', () => {
    const env = resolveWhatsappEnv({
      whatsappToken: 't',
      whatsappPhoneNumberId: 'p',
      public: { siteUrl: 'https://portal.example///' },
    })
    assert.equal(env.publicBaseUrl, 'https://portal.example')
  })

  it('names only env KEYS in code — no values, no process.env, no logging', () => {
    assert.doesNotMatch(source, /process\.env/)
    assert.doesNotMatch(source, /console\.(log|info|warn|error)/)
  })
})

describe('recipient + link helpers (pure)', () => {
  it('normalizes Nigerian national numbers to 234-prefixed E.164 digits', () => {
    assert.equal(toE164Digits('08031234567'), '2348031234567')
    assert.equal(toE164Digits('0803 123 4567'), '2348031234567')
    assert.equal(toE164Digits('+234 803 123 4567'), '2348031234567')
    assert.equal(toE164Digits('2348031234567'), '2348031234567')
    assert.equal(toE164Digits('+44 7700 900123'), '447700900123')
    assert.equal(toE164Digits('12345'), '12345')
    assert.equal(toE164Digits(null), '')
  })

  it('builds the public QR link, or null without a base URL or code', () => {
    assert.equal(
      ticketQrLink('https://portal.example', 'YS-ABC 123'),
      'https://portal.example/api/tickets/qr/YS-ABC%20123',
    )
    assert.equal(ticketQrLink('https://portal.example', ''), null)
    assert.equal(ticketQrLink('', 'YS-ABC123'), null)
  })
})

describe('Meta Cloud API payload shape', () => {
  it('template payload: messaging_product, individual recipient, name/lang/components', () => {
    const components = buildTicketWhatsappComponents({
      registrantName: 'Ada',
      eventName: 'Youth Summit',
      eventLine: 'Sat Dec 12 · 9:00 · Main Auditorium',
      ticketCode: 'YS-ABC123',
      qrLink: 'https://portal.example/api/tickets/qr/YS-ABC123',
    })
    const payload = buildWhatsappTemplatePayload({
      to: '2348031234567',
      templateName: 'ticket_confirmation_wa',
      language: 'en_US',
      components,
    })
    assert.equal(payload.messaging_product, 'whatsapp')
    assert.equal(payload.recipient_type, 'individual')
    assert.equal(payload.to, '2348031234567')
    assert.equal(payload.type, 'template')
    assert.equal(payload.template.name, 'ticket_confirmation_wa')
    assert.deepEqual(payload.template.language, { code: 'en_US' })
    assert.equal(payload.template.components, components)
  })

  it('image header rides by PUBLIC LINK; v6 body carries the seven ticket facts', () => {
    const withQr = buildTicketWhatsappComponents({
      registrantName: 'Adaeze Obi',
      eventName: 'Youth Summit',
      eventLine: 'Sat Dec 12 · 9:00',
      eventDate: 'Sat, 12 Dec 2026 · 10:00 AM',
      eventVenue: 'Main Auditorium',
      eventArea: 'Oke Aro, Ogun',
      teamName: 'Jasper – Red',
      ticketCode: 'YS-ABC123',
      qrLink: 'https://portal.example/api/tickets/qr/YS-ABC123',
    })
    assert.equal(withQr[0].type, 'header')
    assert.deepEqual(withQr[0].parameters, [
      {
        type: 'image',
        image: { link: 'https://portal.example/api/tickets/qr/YS-ABC123' },
      },
    ])
    assert.equal(withQr[1].type, 'body')
    assert.deepEqual(
      withQr[1].parameters.map((parameter) => parameter.text),
      [
        'Adaeze',
        'Youth Summit',
        'Sat, 12 Dec 2026 · 10:00 AM',
        'Main Auditorium',
        'Oke Aro, Ogun',
        'YS-ABC123',
        'Jasper – Red',
      ],
    )
    assert.equal(withQr[2].type, 'button')
    assert.equal(withQr[2].sub_type, 'url')
    assert.equal(withQr[2].index, '0')
    assert.deepEqual(withQr[2].parameters, [{ type: 'text', text: 'YS-ABC123' }])
    assert.equal(withQr[3].type, 'button')
    assert.equal(withQr[3].sub_type, 'quick_reply')
    assert.equal(withQr[3].index, '2')
    assert.deepEqual(withQr[3].parameters, [
      { type: 'payload', payload: 'ATTEND:YS-ABC123' },
    ])

    const withoutQr = buildTicketWhatsappComponents({
      registrantName: '',
      eventName: '',
      eventLine: '',
      ticketCode: 'YS-ABC123',
      qrLink: null,
    })
    // No public link configured means no header image component at all —
    // the text ticket code stays the source of truth either way.
    assert.equal(withoutQr.length, 3)
    assert.deepEqual(
      withoutQr[0].parameters.map((parameter) => parameter.text),
      [
        'Friend',
        'the event',
        'Date to be confirmed',
        'Venue to be confirmed',
        'Address to be confirmed',
        'YS-ABC123',
        'General',
      ],
    )
    assert.equal(withoutQr[1].type, 'button')
    assert.equal(withoutQr[2].sub_type, 'quick_reply')
  })

  it('formats the v6 event date from parts — stable across ICU versions', () => {
    assert.equal(
      formatWhatsappEventDate('2026-12-12T09:00:00.000Z'),
      'Sat, 12 Dec 2026 · 10:00 AM',
    )
    assert.equal(formatWhatsappEventDate(null), '')
    assert.equal(formatWhatsappEventDate('not-a-date'), '')
  })

  it('renders the v6 date slot as a start–end range when the end is valid', () => {
    // Same day: date once, both times.
    assert.equal(
      formatWhatsappEventDate('2026-12-12T09:00:00.000Z', '2026-12-12T12:00:00.000Z'),
      'Sat, 12 Dec 2026 · 10:00 AM – 1:00 PM',
    )
    // Multi-day: full datetimes on both sides.
    assert.equal(
      formatWhatsappEventDate('2026-12-25T08:00:00.000Z', '2026-12-28T13:00:00.000Z'),
      'Fri, 25 Dec 2026 · 9:00 AM – Mon, 28 Dec 2026 · 2:00 PM',
    )
    // Missing, invalid or non-positive ends fall back to the start alone.
    assert.equal(
      formatWhatsappEventDate('2026-12-12T09:00:00.000Z', null),
      'Sat, 12 Dec 2026 · 10:00 AM',
    )
    assert.equal(
      formatWhatsappEventDate('2026-12-12T09:00:00.000Z', 'not-a-date'),
      'Sat, 12 Dec 2026 · 10:00 AM',
    )
    assert.equal(
      formatWhatsappEventDate('2026-12-12T09:00:00.000Z', '2026-12-12T09:00:00.000Z'),
      'Sat, 12 Dec 2026 · 10:00 AM',
    )
  })

  it('targets the pinned messages endpoint', () => {
    assert.equal(
      whatsappMessagesUrl({ apiVersion: '21.0', phoneNumberId: 'PID' }),
      'https://graph.facebook.com/v21.0/PID/messages',
    )
  })
})

describe('async ticket send: structured outcomes, never throws (registration path)', () => {
  const body = [{ type: 'body', parameters: [{ type: 'text', text: 'hello' }] }]

  it('delivers: accepted, provider reference from the Meta wamid', async () => {
    const calls = []
    const outcome = await sendTicketWhatsappTemplate({
      env: ENV,
      sendKey: 'ticket:reg-1',
      to: '08031234567',
      templateName: ENV.templateNameTicket,
      language: ENV.templateLang,
      components: body,
      fetchImpl: async (url, init) => {
        calls.push({ url, init })
        return {
          ok: true,
          status: 200,
          json: async () => ({ messages: [{ id: 'wamid-1' }] }),
        }
      },
    })
    assert.deepEqual(outcome, {
      sendKey: 'ticket:reg-1',
      accepted: true,
      providerReference: 'wamid-1',
      error: null,
      providerCode: null,
    })
    // Wire contract (CTO ADR): POST v{VERSION}/{PHONE_NUMBER_ID}/messages,
    // Bearer token — no BSP anywhere.
    assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/test-phone-id/messages')
    assert.equal(calls[0].init.headers.Authorization, 'Bearer test-token')
    // F1: every live send carries a timeout signal.
    assert.ok(calls[0].init.signal instanceof AbortSignal)
    const sent = JSON.parse(calls[0].init.body)
    // The leading-0 national number became E.164 digits on the wire.
    assert.equal(sent.to, '2348031234567')
    assert.equal(sent.template.name, 'ticket_confirmation_wa')
  })

  it('maps a provider HTTP error to a reason code — never a thrown error', async () => {
    const outcome = await sendTicketWhatsappTemplate({
      env: ENV,
      sendKey: 'ticket:reg-2',
      to: '2348031234567',
      templateName: ENV.templateNameTicket,
      language: ENV.templateLang,
      components: body,
      fetchImpl: async () => ({
        ok: false,
        status: 400,
        // A provider body that echoes PII must NOT survive into the result —
        // only the numeric code is kept.
        json: async () => ({
          error: { message: 'bad template for Ada 08031234567', code: 132000 },
        }),
      }),
    })
    assert.deepEqual(outcome, {
      sendKey: 'ticket:reg-2',
      accepted: false,
      providerReference: null,
      error: 'http_error',
      providerCode: 132000,
    })
    assert.doesNotMatch(JSON.stringify(outcome), /Ada|08031234567/)
  })

  it('maps a network failure the same way', async () => {
    const outcome = await sendTicketWhatsappTemplate({
      env: ENV,
      sendKey: 'ticket:reg-3',
      to: '2348031234567',
      templateName: ENV.templateNameTicket,
      language: ENV.templateLang,
      components: body,
      fetchImpl: async () => {
        throw new Error('ECONNRESET')
      },
    })
    assert.deepEqual(outcome, {
      sendKey: 'ticket:reg-3',
      accepted: false,
      providerReference: null,
      error: 'network_error',
      providerCode: null,
    })
  })

  it('refuses locally — no fetch at all — on invalid recipient, missing template, empty body', async () => {
    const calls = []
    const fetchImpl = async () => {
      calls.push(1)
      return { ok: true, status: 200, json: async () => ({}) }
    }
    const base = {
      env: ENV,
      sendKey: 'ticket:reg-4',
      to: '2348031234567',
      templateName: ENV.templateNameTicket,
      language: ENV.templateLang,
      components: body,
      fetchImpl,
    }
    assert.equal(
      (await sendTicketWhatsappTemplate({ ...base, to: '123' })).error,
      'invalid_recipient',
    )
    assert.equal(
      (await sendTicketWhatsappTemplate({ ...base, templateName: '' })).error,
      'missing_template',
    )
    assert.equal(
      (await sendTicketWhatsappTemplate({ ...base, components: [] })).error,
      'empty_body',
    )
    assert.equal(calls.length, 0, 'no provider call happens for a local refusal')
  })
})

describe('StubTransport-compatible live transport (the campaign tick swap)', () => {
  const body = [{ type: 'body', parameters: [{ type: 'text', text: 'hello' }] }]

  it('refuses a request the tick cannot honestly fulfill, with a named reason', () => {
    const transport = makeLiveWhatsappTransport(ENV)
    const result = transport.send({
      sendKey: 'campaign:x',
      channel: 'whatsapp',
      renderedText: '',
    })
    assert.deepEqual(result, {
      sendKey: 'campaign:x',
      accepted: false,
      providerReference: '',
    })
    assert.equal(transport.outcomes[0].error, 'invalid_recipient')
  })

  it('accepts with the extended fields, then records the real provider outcome', async () => {
    const seen = []
    const transport = makeLiveWhatsappTransport(ENV, {
      fetchImpl: okFetch({ messages: [{ id: 'wamid-9' }] }),
      onOutcome: (outcome) => seen.push(outcome),
    })
    const result = transport.send({
      sendKey: 'campaign:y',
      channel: 'whatsapp',
      renderedText: '',
      to: '08031234567',
      templateName: ENV.templateNameTicket,
      components: body,
    })
    assert.deepEqual(result, {
      sendKey: 'campaign:y',
      accepted: true,
      providerReference: 'wa:queued:campaign:y',
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(transport.outcomes, [
      {
        sendKey: 'campaign:y',
        accepted: true,
        providerReference: 'wamid-9',
        error: null,
        providerCode: null,
      },
    ])
    assert.deepEqual(seen, transport.outcomes)
  })

  it('a provider failure lands in outcomes while send itself never throws', async () => {
    const transport = makeLiveWhatsappTransport(ENV, {
      fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }),
    })
    transport.send({
      sendKey: 'campaign:z',
      channel: 'whatsapp',
      renderedText: '',
      to: '2348031234567',
      templateName: 't',
      components: body,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(transport.outcomes[0].accepted, false)
    assert.equal(transport.outcomes[0].error, 'http_error')
  })

  it('transportFor: recording stub when env is unset, live transport when configured', () => {
    assert.equal(whatsappTransportFor({}), stubWhatsapp)
    const live = whatsappTransportFor({ whatsappToken: 't', whatsappPhoneNumberId: 'p' })
    assert.notEqual(live, stubWhatsapp)
    assert.equal(live.channel, 'whatsapp')
  })
})
