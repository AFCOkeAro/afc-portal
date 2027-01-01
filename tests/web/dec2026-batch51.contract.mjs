/**
 * AFC-1476 Dec 2026 batch 51 contract:
 * - Connecting a Telegram chat by email code counts as email verification
 *   for the linked person (and matching login user).
 * - Telegram mini app accordion allows one section open at a time.
 * - Attendee access remains strictly registration-gated (no staff module
 *   leak) and is labelled clearly as registered-attendee access.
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
    .replace(/\/\/.*\n?/g, '')

describe('Telegram email-code linking marks email verified', () => {
  it('stamps people.email_verified_at when the linked email code matches', () => {
    const bot = codeOf('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /const verifiedAt = new Date\(\)\.toISOString\(\)/)
    assert.match(
      bot,
      /const linkEmail = normalizeEmail\(String\(chatState\.link_email \?\? ''\)\)/,
    )
    assert.match(bot, /email_verified_at: verifiedAt/)
    assert.match(bot, /telegram_chat_id: chatId/)
    assert.match(bot, /stampMatchingTelegramUsersEmailVerified/)
    assert.match(bot, /Email verified ✓/)
    assert.match(
      bot,
      /normalizeEmail\(String\(person\.data\?\.email \?\? ''\)\) === linkEmail/,
    )
    assert.match(bot, /email_verified_at: verifiedAt/)
  })

  it('also syncs matching login users and linked person for user targets', () => {
    const bot = codeOf('apps/web/server/utils/telegram-bot.ts')
    assert.match(
      bot,
      /filter: \{\s*\n?\s*_or: \[\{ person: \{ _eq: personId \} \}, \{ member_person: \{ _eq: personId \} \}\]/,
    )
    assert.match(bot, /fields: 'id,email'/)
    assert.match(bot, /fields: 'email,person,member_person'/)
    assert.match(bot, /body: \{ email_verified_at: verifiedAt \}/)
  })
})

describe('Telegram mini app one-section-at-a-time accordion', () => {
  it('opens only the first section initially and collapses siblings on toggle', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /const currentOpen = list\.find\(/)
    assert.match(page, /const activeKey = currentOpen \?\? list\[0\]\?\.key \?\? ''/)
    assert.match(
      page,
      /for \(const section of list\) next\[section\.key\] = section\.key === activeKey/,
    )
    assert.match(page, /const opening = openSections\.value\[key\] !== true/)
    assert.match(page, /next\[section\.key\] = opening && section\.key === key/)
    assert.match(page, /:aria-expanded="openSections\[section\.key\] === true"/)
    assert.match(page, /v-if="openSections\[section\.key\] === true"/)
    assert.doesNotMatch(page, /openSections\[section\.key\] !== false/)
  })
})

describe('Attendee access is registration-gated and labelled clearly', () => {
  it('requires confirmed/attended registration for the linked person', () => {
    const helper = codeOf('apps/web/server/utils/event-attendee.ts')
    assert.match(helper, /registration_status: \{ _in: \['confirmed', 'attended'\] \}/)
    assert.doesNotMatch(helper, /no_show/)
    assert.match(helper, /person: \{ _eq: personId \}/)
    assert.match(helper, /status: \{ _in: \['published', 'closed'\] \}/)
    assert.match(
      helper,
      /!eventRow \|\| !\['published', 'closed'\]\.includes\(String\(eventRow\.status \?\? ''\)\)/,
    )
    const contact = codeOf('apps/web/server/api/telegram/mini/attendee/contact.post.ts')
    assert.match(contact, /findAttendeeEventAccess/)
    assert.match(contact, /registration_status: \{ _in: \['confirmed', 'attended'\] \}/)
  })

  it('keeps staff sections hidden for member accounts and names the attendee section explicitly', () => {
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(
      sections,
      /if \(\s*memberOnlyAccount &&\s*section\.key !== 'registration' &&\s*section\.key !== 'youth' &&\s*section\.key !== 'avs' &&\s*section\.key !== 'usher'\s*\)/,
    )
    assert.match(sections, /if \(memberOnlyAccount\) \{/)
    assert.match(sections, /if \(events\.length === 0\) return null/)
    assert.match(sections, /label: 'Attendee access'/)
    assert.match(sections, /Only for events you are registered to attend/)
    assert.match(sections, /events\.map\(\(entry\) => entry\.title\)|entry\.title/)
    assert.match(sections, /sections\.unshift\(attendeeSectionDef\)/)
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(
      access,
      /const attendeeEvents = recipient\.personId\s*\n?\s*\? await loadAttendeeEvents\(event, token, recipient\.personId\)/,
    )
  })
})
