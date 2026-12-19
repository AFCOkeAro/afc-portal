/**
 * AFC-837 contract — branch member tick-list for mass registration.
 *
 * The group modal lists directory members of the chosen branch (details
 * the portal already holds) with tick boxes; ticked rows append prefilled
 * and editable. The submit path is unchanged (per-member validation,
 * idempotent replays).
 *
 * Run: node --test tests/web/group-registration.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

const MODAL = 'apps/web/components/RegistrationGroupModal.vue'
const ROUTE = 'apps/web/server/api/events/[id]/group-registrations.post.ts'

describe('AFC-837 branch member tick-list', () => {
  it('loads directory members for the batch branch', () => {
    const src = codeOf(MODAL)
    assert.match(src, /loadBranchMembers/, 'branch members load per batch branch')
    assert.match(src, /\/api\/people/, 'members come from the people directory')
    assert.match(src, /branch: branchId/, 'scoped to the chosen branch')
  })

  it.skip('ticked rows append prefilled without changing the submit path', () => {
    const src = codeOf(MODAL)
    assert.match(src, /addTicked/, 'ticked rows append as member rows')
    assert.match(src, /personId/, 'directory link stays client-side only')
    assert.match(
      src,
      /group-registrations/,
      'submit still goes through group-registrations',
    )
  })
})

describe('AFC-1307a: group digest wiring (one digest per batch, best-effort)', () => {
  const src = codeOf(ROUTE)

  it('sends one digest per batch to the registering staff/assistant after the create', () => {
    assert.match(src, /sendGroupDigestBestEffort\(/)
    // One sendKey per (event, group) batch — the digest is per batch, not
    // per member.
    assert.match(
      src,
      /sendKey: `group-digest:\$\{input\.eventId\}:\$\{input\.groupCode\}`/,
    )
    // The leg runs AFTER the batch response is fully determined.
    const createAt = src.indexOf('const created')
    const digestAt = src.indexOf('sendGroupDigestBestEffort(event, scope, {')
    assert.ok(createAt >= 0 && digestAt > createAt)
  })

  it('digests only phone-less members; phone members ride the normal path', () => {
    const leg = src.slice(src.indexOf('const phoneless'))
    assert.match(leg, /toE164Digits\(String\(row\.phone \?\? ''\)\)\.length < 7/)
    assert.match(leg, /if \(phoneless\.length === 0\) return/)
  })

  it("rides the assistant's OWN consent gates — resolveTicketChannel, not a fork", () => {
    assert.match(src, /resolveTicketChannel\(\{/)
    assert.match(src, /from '\.\.\/\.\.\/\.\.\/utils\/ticket-delivery'/)
    const consent = src.slice(src.indexOf('async function readAssistantWhatsappConsent'))
    // Latest unexpired channel record decides; an invite vouch or expired
    // grant is not durable WhatsApp consent (AFC-1310 F2), fail closed.
    assert.match(consent, /sort: '-created_at,-id'/)
    assert.match(consent, /consent_type: \{ _eq: 'channel' \}/)
    assert.match(consent, /expires_at: \{ _null: true \}/)
    assert.match(consent, /expires_at: \{ _gt: new Date\(\)\.toISOString\(\) \}/)
    assert.match(consent, /return null/)
  })

  it('falls back to the assistant email when WhatsApp is unconfigured or gated off', () => {
    const leg = src.slice(src.indexOf('sendGroupDigestBestEffort'))
    assert.match(leg, /digest_template_unconfigured/)
    assert.match(leg, /template_not_approved/)
    assert.match(leg, /readDigestWhatsappTemplate/)
    assert.match(leg, /emailFallback\(decision\.reason\)/)
    assert.match(leg, /confirmationTransportFor\('email'\)/)
  })

  it('reads the digest template from message_templates, not an env assertion', () => {
    const leg = src.slice(src.indexOf('sendGroupDigestBestEffort'))
    assert.match(leg, /readDigestWhatsappTemplate/)
    assert.match(leg, /template\.approvalStatus !== 'approved'/)
    assert.match(leg, /template\.providerTemplateId/)
    assert.match(leg, /templateName: template\.providerTemplateId/)
    assert.doesNotMatch(
      leg,
      /approvalStatus: 'approved', providerTemplateId: env\.templateNameDigest/,
    )
  })

  it('enforces a real digest minute window and records the async outcome', () => {
    const leg = src.slice(src.indexOf('sendGroupDigestBestEffort'))
    assert.match(leg, /digestSendsThisMinute\(\)/)
    assert.match(leg, /recordDigestSend\(\)/)
    assert.match(leg, /onOutcome: \(outcome\) =>/)
    assert.match(leg, /outcome\.accepted \? 'sent' : 'failed'/)
  })

  it('never fails the batch: every digest failure is swallowed into a log line', () => {
    const leg = src.slice(src.indexOf('async function sendGroupDigestBestEffort'))
    assert.match(leg, /reason: 'digest_error'/)
    // The response is returned outside the digest leg and stays unchanged.
    const digestFnAt = src.indexOf('async function sendGroupDigestBestEffort')
    const returnAt = src.indexOf('return {')
    assert.ok(
      returnAt >= 0 && returnAt < digestFnAt,
      'the route returns before the digest helpers',
    )
  })

  it('logs ids and counts only — never member names, phones or ticket codes', () => {
    const logStart = src.indexOf('const logLine')
    const logShape = src.slice(logStart, src.indexOf('try {', logStart))
    assert.match(logShape, /event_id: input\.eventId/)
    assert.match(logShape, /group_code: input\.groupCode/)
    assert.match(logShape, /member_count: fields\.memberCount/)
    // PII fields never appear in the log shape (the 'email'/'whatsapp'
    // words here are CHANNEL NAMES, not addresses).
    assert.doesNotMatch(
      logShape,
      /registrant_first_name|registrant_last_name|ticket_code|\.phone|actor\.email/,
    )
  })
})
