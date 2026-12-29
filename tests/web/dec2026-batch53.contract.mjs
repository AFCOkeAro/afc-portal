/**
 * AFC-1476 Dec 2026 batch 53 contract:
 * - Poll the events@ "Failed Message" mailbox for bounce notices.
 * - On first hard bounce: flag people.email_bounced + details and add an
 *   email suppression row. Inbox-full (quota) and delay notices are NOT
 *   suppressed/flagged.
 * - Every email send path checks the bounce/suppression block first.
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
const exists = (rel) => existsSync(path.join(root, rel))

const MIGRATION =
  'services/directus/schema/migrations/20261222_0258_email_bounce_suppression.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261222_0258_email_bounce_suppression.down.sql'

describe('Email bounce flags, suppression and mailbox poller', () => {
  it('ships migration 0258 with account flag fields, event log and rollback', () => {
    assert.ok(exists(MIGRATION))
    assert.ok(exists(DOWN))
    assert.ok(exists('tests/db/189_email_bounce_suppression.sql'))
    const sql = codeOf(MIGRATION)
    assert.match(
      sql,
      /ADD COLUMN IF NOT EXISTS email_bounced boolean NOT NULL DEFAULT false/,
    )
    assert.match(sql, /ADD COLUMN IF NOT EXISTS email_bounced_at timestamptz/)
    assert.match(sql, /email_bounce_type IN \('hard', 'mailbox_full', 'soft'\)/)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS email_bounce_events/)
    assert.match(sql, /message_key\s+text NOT NULL UNIQUE/)
    assert.match(sql, /GRANT SELECT, INSERT ON email_bounce_events TO directus_app/)
    const down = codeOf(DOWN)
    assert.match(down, /refusing to roll back email bounce suppression/)
    assert.match(down, /DROP TABLE IF EXISTS email_bounce_events/)
  })

  it('classifies hard bounces as suppressing and ignores delay/mailbox full', () => {
    const src = codeOf('apps/web/server/utils/email-bounces.ts')
    assert.match(src, /export function classifyEmailBounce/)
    assert.match(src, /const MAILBOX_FULL_RE =/)
    assert.match(src, /const DELAY_RE =/)
    assert.match(
      src,
      /const bounceType: EmailBounceType = mailboxFull \? 'mailbox_full' : 'hard'/,
    )
    assert.match(src, /shouldSuppress: bounceType === 'hard'/)
    assert.match(src, /shouldSuppress: bounceType === 'hard'/)
    assert.match(src, /isBounce: false,\s*\n?\s*bounceType: 'soft'/)
    assert.match(src, /extractRecipientEmails/)
    assert.match(src, /matchAll\(\/<\(\[A-Z0-9/)
  })

  it('flags matching people and inserts a communication_suppressions row once', () => {
    const src = codeOf('apps/web/server/utils/email-bounces.ts')
    assert.match(src, /export async function recordEmailBounce/)
    assert.match(src, /email_bounced: true/)
    assert.match(src, /email_bounced_at: person\.email_bounced_at \?\? now/)
    assert.match(src, /email_bounce_type: input\.bounceType/)
    assert.match(src, /email_bounce_address: recipient/)
    assert.match(src, /emailSuppressionHash/)
    assert.match(src, /contact_hash: hash/)
    assert.match(src, /channel: 'email'/)
    assert.match(src, /reason: 'invalid_contact'/)
    assert.match(src, /\/items\/email_bounce_events/)
    assert.match(src, /filter: \{ message_key: \{ _eq: input\.messageKey \} \}/)
    assert.match(src, /if \(input\.shouldSuppress\)/)
  })

  it('checks suppression/flag before every email send path', () => {
    const util = codeOf('apps/web/server/utils/email-bounces.ts')
    assert.match(util, /export async function isEmailBlockedForSend/)
    assert.match(util, /email_bounce_address/)
    assert.match(util, /channel: \{ _in: \['email', 'all'\] \}/)
    assert.match(util, /export async function assertEmailAllowedForSend/)
    for (const [rel, pattern] of [
      [
        'apps/web/server/utils/ticket-send.ts',
        /assertEmailAllowedForSend\(event, row\.email\)/,
      ],
      [
        'apps/web/server/utils/member-mail.ts',
        /assertEmailAllowedForSend\(event, email\.to\)/,
      ],
      [
        'apps/web/server/utils/room-notify.ts',
        /isEmailBlockedForSend\(event, recipient\.email\)/,
      ],
      [
        'apps/web/server/utils/telegram-notify.ts',
        /isEmailBlockedForSend\(event, recipient\)/,
      ],
      [
        'apps/web/server/api/visitors/[id]/message.post.ts',
        /assertEmailAllowedForSend\(event, to\)/,
      ],
      [
        'apps/web/server/api/tickets/email-invite.post.ts',
        /assertEmailAllowedForSend\(event, to\)/,
      ],
      [
        'apps/web/server/api/events/[id]/registrations/message.post.ts',
        /isEmailBlockedForSend\(event, row\.email\)/,
      ],
      [
        'apps/web/server/api/events/[id]/non-registrants/message.post.ts',
        /isEmailBlockedForSend\(event, row\.email\)/,
      ],
      [
        'apps/web/server/api/events/[id]/teams/notify.post.ts',
        /isEmailBlockedForSend\(event, email\)/,
      ],
    ]) {
      assert.match(codeOf(rel), pattern, rel)
    }
    const ticket = codeOf('apps/web/server/utils/ticket-send.ts')
    assert.match(ticket, /smtpConfirmationTransport\(\s*\n?\s*event\?:/)
    assert.match(ticket, /isEmailBlockedForSend\(event, request\.to\)/)
    const register = codeOf('apps/web/server/api/register.post.ts')
    assert.match(register, /smtpConfirmationTransport\(event\)/)
  })

  it('polls the Failed Message mailbox over IMAP and exposes a cron route', () => {
    const imap = codeOf('apps/web/server/utils/imap-mailbox.ts')
    assert.match(imap, /export async function fetchImapBounceMessages/)
    assert.match(imap, /BODY\.PEEK\[\]/)
    assert.match(imap, /NUXT_BOUNCE_MAILBOX \|\| 'Failed Message'/)
    const util = codeOf('apps/web/server/utils/email-bounces.ts')
    assert.match(util, /export async function syncEmailBounces/)
    assert.match(util, /fetchImapBounceMessages/)
    assert.match(util, /parseRawEmail/)
    assert.match(util, /classifyEmailBounce/)
    assert.match(util, /if \(options\.dry\)/)
    const route = codeOf('apps/web/server/api/cron/email-bounces.post.ts')
    assert.ok(exists('apps/web/server/api/cron/email-bounces.post.ts'))
    assert.match(route, /isLoopback\(event\)/)
    assert.match(route, /syncEmailBounces\(event, \{ dry, limit \}\)/)
  })

  it('shows the bounced flag on the person profile and clears it on email change', () => {
    const api = codeOf('apps/web/server/api/people/[id].get.ts')
    assert.match(api, /'email_bounced'/)
    assert.match(api, /'email_bounce_reason'/)
    const page = codeOf('apps/web/pages/people/[id].vue')
    assert.match(page, /v-if="person\.email_bounced"/)
    assert.match(page, /Email sending is stopped for this account/)
    const member = codeOf('apps/web/server/api/member/me.patch.ts')
    assert.match(member, /updates\.email_bounced = false/)
    const admin = codeOf('apps/web/server/api/people/[id].patch.ts')
    assert.match(admin, /payload\.email_bounced = false/)
  })
})
