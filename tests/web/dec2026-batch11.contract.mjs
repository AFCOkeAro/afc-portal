/**
 * AFC-1476 Dec 2026 batch 11 contract:
 * Telegram /link clarity + diagnostics after a staff member did not receive a
 * code (chat remained awaiting_email; no email was ever submitted).
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('Telegram chat-link flow accepts inline email and prompts clearly', () => {
  const bot = read('apps/web/server/utils/telegram-bot.ts')

  it('supports /link email@example.com in one message and validates the address', () => {
    assert.match(bot, /const linkArg = trimmed\.slice\(first\.length\)\.trim\(\)/)
    assert.match(bot, /TELEGRAM_LINK_EMAIL_RE/)
    assert.match(bot, /Send \/link you@example\.com with the email on your church record/)
    assert.match(
      bot,
      /beginTelegramLinkEmail\(event, token, serverToken, chatId, linkArg\)/,
    )
  })

  it('asks for the email with a Telegram force-reply field and clearer next-step copy', () => {
    assert.match(bot, /Send your email address as the next message/)
    assert.match(bot, /force_reply: true/)
    assert.match(bot, /input_field_placeholder: 'Your email address'/)
  })

  it('centralises email-code sending, handles unknown targets and logs PII-free outcomes', () => {
    assert.match(bot, /async function beginTelegramLinkEmail\(/)
    assert.match(bot, /await findTelegramLinkTarget\(event, serverToken, email\)/)
    assert.match(bot, /await sendTelegramLinkCodeEmail\(event, \{/)
    assert.match(bot, /event: 'telegram_link'/)
    assert.match(bot, /stage: 'code_email'/)
    assert.match(bot, /outcome: 'sent'/)
    assert.match(bot, /outcome: 'failed'/)
    assert.match(bot, /stage: 'email_submitted'/)
    assert.match(bot, /link_step: 'awaiting_code'/)
    assert.match(
      bot,
      /await beginTelegramLinkEmail\(event, token, serverToken, chatId, email\)/,
    )
  })
})
