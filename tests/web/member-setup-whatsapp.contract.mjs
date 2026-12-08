/**
 * Member set-password WhatsApp contract (AFC-1403, template
 * afc_member_setup_link_v3, UTILITY, en_US).
 *
 * Pure node:test, NO network: the sender takes an injected fetch.
 * - Body carries exactly one text variable (first name, 'Friend' fallback).
 * - The URL button carries ONLY the token suffix (Meta appends it to
 *   .../member/setup?token=), mirroring the ticket flow's suffix rule.
 * - Outcome mapping: invalid recipient / missing template-token / HTTP
 *   with numeric code / network throw — never a throw, never PII echo.
 *
 * Run: node --test tests/web/member-setup-whatsapp.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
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

const {
  MEMBER_SETUP_WHATSAPP_LANG,
  MEMBER_SETUP_WHATSAPP_TEMPLATE,
  buildMemberSetupWhatsappComponents,
  buildWhatsappTemplatePayload,
  sendMemberSetupWhatsappTemplate,
} = await import('../../apps/web/server/utils/whatsapp-transport.ts')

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

describe('member setup template identity', () => {
  it('names the approved template and locale', () => {
    assert.equal(MEMBER_SETUP_WHATSAPP_TEMPLATE, 'afc_member_setup_link_v3')
    assert.equal(MEMBER_SETUP_WHATSAPP_LANG, 'en_US')
  })

  it('builds body name + url-button token suffix only', () => {
    const components = buildMemberSetupWhatsappComponents({
      firstName: 'Tobi',
      setupToken: 'ABC123',
    })
    assert.equal(components.length, 2)
    assert.equal(components[0].type, 'body')
    assert.deepEqual(components[0].parameters, [{ type: 'text', text: 'Tobi' }])
    assert.equal(components[1].type, 'button')
    assert.equal(components[1].sub_type, 'url')
    assert.equal(components[1].index, '0')
    // Suffix only — never the full URL (Meta appends it to the template URL).
    assert.deepEqual(components[1].parameters, [{ type: 'text', text: 'ABC123' }])
  })

  it('falls back to Friend for a blank name', () => {
    const [body] = buildMemberSetupWhatsappComponents({
      firstName: '  ',
      setupToken: 'X',
    })
    assert.deepEqual(body.parameters, [{ type: 'text', text: 'Friend' }])
  })
})

describe('member setup send outcome mapping', () => {
  const base = {
    env: ENV,
    sendKey: 'member-setup:person-1',
    to: '+2348012345678',
    firstName: 'Tobi',
    setupToken: 'TOKEN123',
    templateName: 'afc_member_setup_link_v3',
    language: 'en_US',
  }

  it('posts the template payload and accepts the wamid', async () => {
    let seen = null
    const fetchImpl = async (url, init) => {
      seen = { url, init: { ...init, body: JSON.parse(init.body) } }
      return {
        ok: true,
        status: 200,
        json: async () => ({ messages: [{ id: 'wamid.X' }] }),
      }
    }
    const outcome = await sendMemberSetupWhatsappTemplate({ ...base, fetchImpl })
    assert.equal(outcome.accepted, true)
    assert.equal(outcome.providerReference, 'wamid.X')
    assert.equal(outcome.error, null)
    assert.match(seen.url, /graph\.facebook\.com\/v21\.0\/test-phone-id\/messages/)
    assert.equal(seen.init.body.template.name, 'afc_member_setup_link_v3')
    assert.equal(seen.init.body.template.language.code, 'en_US')
    assert.equal(seen.init.body.to, '2348012345678')
  })

  it('refuses a bad recipient and a missing token without fetching', async () => {
    let called = 0
    const fetchImpl = async () => {
      called += 1
      return { ok: true, status: 200, json: async () => ({}) }
    }
    const badPhone = await sendMemberSetupWhatsappTemplate({
      ...base,
      to: '123',
      fetchImpl,
    })
    assert.equal(badPhone.accepted, false)
    assert.equal(badPhone.error, 'invalid_recipient')
    const noToken = await sendMemberSetupWhatsappTemplate({
      ...base,
      setupToken: '  ',
      fetchImpl,
    })
    assert.equal(noToken.accepted, false)
    assert.equal(noToken.error, 'missing_template')
    assert.equal(called, 0)
  })

  it('maps HTTP failures to code-only reasons and never throws', async () => {
    const outcome = await sendMemberSetupWhatsappTemplate({
      ...base,
      fetchImpl: okFetch({ error: { code: 132000, message: 'Would expose PII' } }),
    })
    // Harness okFetch always answers ok:true; emulate the failure path:
    const failed = await sendMemberSetupWhatsappTemplate({
      ...base,
      fetchImpl: async () => ({
        ok: false,
        status: 400,
        json: async () => ({
          error: { code: 132000, message: 'number template mismatch' },
        }),
      }),
    })
    assert.equal(failed.accepted, false)
    assert.equal(failed.error, 'http_error')
    assert.equal(failed.providerCode, 132000)
    assert.equal(outcome.accepted, true)
    const down = await sendMemberSetupWhatsappTemplate({
      ...base,
      fetchImpl: async () => {
        throw new Error('brownout')
      },
    })
    assert.equal(down.accepted, false)
    assert.equal(down.error, 'network_error')
  })
})

describe('template payload helper carries the member setup send', () => {
  it('keeps messaging_product/recipient/to/type envelope', () => {
    const payload = buildWhatsappTemplatePayload({
      to: '2348012345678',
      templateName: 'afc_member_setup_link_v3',
      language: 'en_US',
      components: buildMemberSetupWhatsappComponents({ firstName: 'T', setupToken: 'K' }),
    })
    assert.equal(payload.messaging_product, 'whatsapp')
    assert.equal(payload.type, 'template')
  })
})
