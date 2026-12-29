/**
 * Comms-history contract tests.
 *
 * Pure node:test, NO network: the writer builders, the webhook receipt
 * mapping and the history route shape are asserted against the real
 * modules, so the log the history UI reads is the log the sends write:
 *  1. buildCommsLogRows emits a header + recipient pair that satisfies the
 *     table CHECK contracts (send state always carries a real consent basis
 *     and no exclusion reason; failures carry a stable code, never a
 *     provider payload echo).
 *  2. The webhook receipt mapping only moves rows forward (a late `sent`
 *     never clears `read`; a failure never overwrites `read`).
 *  3. The history route filters by platform/status/date/contact, joins the
 *     campaign/event context, and strips recipient internals per grant.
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

const { buildCommsLogRows } =
  await import('../../apps/web/server/utils/communication-log.ts')
const { receiptPatchForStatus, mayAdvanceReceipt } =
  await import('../../apps/web/server/utils/whatsapp-receipts.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

describe('comms log writer (pure builders)', () => {
  it('emits a header + recipient pair with the send facts, no message content', () => {
    const { header, recipient } = buildCommsLogRows(
      {
        channel: 'whatsapp',
        contact: '2348031234567',
        consentBasis: 'explicit_opt_in',
        status: 'sent',
        providerReference: 'wamid-1',
        messageRef: 'afc_event_ticket_qr_v6',
      },
      '2026-12-05T10:00:00.000Z',
    )
    assert.equal(header.source_kind, 'manual')
    assert.equal(header.status, 'sent')
    assert.equal(recipient.channel, 'whatsapp')
    assert.equal(recipient.contact_value, '2348031234567')
    assert.equal(recipient.consent_basis, 'explicit_opt_in')
    assert.equal(recipient.status, 'sent')
    assert.equal(recipient.exclusion_reason, null)
    assert.equal(recipient.provider_message_id, 'wamid-1')
    assert.equal(recipient.error_detail, null)
    assert.equal(recipient.sent_at, '2026-12-05T10:00:00.000Z')
    assert.equal(recipient.message_rendered, 'afc_event_ticket_qr_v6')
  })

  it('records failures with a stable code and no provider echo', () => {
    const { recipient } = buildCommsLogRows(
      {
        channel: 'whatsapp',
        contact: '2348031234567',
        consentBasis: 'explicit_opt_in',
        status: 'failed',
        errorDetail: 'http_error',
      },
      '2026-12-05T10:00:00.000Z',
    )
    assert.equal(recipient.status, 'failed')
    assert.equal(recipient.error_detail, 'http_error')
    assert.equal(recipient.sent_at, null)
    assert.equal(recipient.exclusion_reason, null)
  })

  it('coerces a blank event link to null so uuid columns never see an empty string', () => {
    const { header } = buildCommsLogRows(
      {
        channel: 'email',
        contact: 'ada@example.org',
        consentBasis: 'legitimate_interest',
        status: 'sent',
        event: '   ',
      },
      '2026-12-05T10:00:00.000Z',
    )
    assert.equal(header.event, null)
  })
})

describe('webhook receipt mapping (forward only)', () => {
  it('maps provider statuses to recipient patches', () => {
    assert.deepEqual(receiptPatchForStatus('sent'), {
      status: 'sent',
      stampField: 'sent_at',
    })
    assert.deepEqual(receiptPatchForStatus('delivered'), {
      status: 'delivered',
      stampField: 'delivered_at',
    })
    assert.deepEqual(receiptPatchForStatus('read'), {
      status: 'read',
      stampField: 'read_at',
    })
    assert.deepEqual(receiptPatchForStatus('failed'), {
      status: 'failed',
      stampField: null,
    })
    assert.equal(receiptPatchForStatus('unknown-future'), null)
  })

  it('never moves a row backwards and never lets failure overwrite read', () => {
    assert.equal(mayAdvanceReceipt('queued', 'sent'), true)
    assert.equal(mayAdvanceReceipt('sent', 'delivered'), true)
    assert.equal(mayAdvanceReceipt('delivered', 'read'), true)
    assert.equal(mayAdvanceReceipt('read', 'delivered'), false)
    assert.equal(mayAdvanceReceipt('read', 'sent'), false)
    assert.equal(mayAdvanceReceipt('sent', 'failed'), true)
    assert.equal(mayAdvanceReceipt('read', 'failed'), false)
  })
})

describe('history route: filters, joins, grant stripping', () => {
  const src = codeOf('apps/web/server/api/communications/history.get.ts')

  it('requires the communications read grant and nothing else', () => {
    assert.match(src, /requireCan\(scope, 'communications', 'read'\)/)
    assert.doesNotMatch(
      src,
      /requireCan\(scope, 'communications', '(create|update|delete)'\)/,
    )
  })

  it('filters by platform, status, date range, contact and campaign', () => {
    assert.match(src, /channel: \{ _eq: channel \}/)
    assert.match(src, /status: \{ _eq: status \}/)
    assert.match(src, /created_at: \{ _gte: from \}/)
    assert.match(src, /created_at: \{ _lte: to \}/)
    assert.match(src, /contact_value: \{ _contains: search \}/)
    assert.match(src, /communication: \{ _in: headerCommunications \}/)
  })

  it('joins campaign names and event titles for context', () => {
    assert.match(src, /campaign_name/)
    assert.match(src, /event_title/)
    assert.match(src, /event_invites/)
  })

  it('strips recipient internals per grant and caps pages', () => {
    assert.match(src, /stripHiddenMany/)
    assert.match(src, /visibleFields\(scope, 'communication_recipients'/)
    assert.match(src, /Math\.min\(100, Math\.max\(1, Number\(query\.limit\)/)
  })
})
