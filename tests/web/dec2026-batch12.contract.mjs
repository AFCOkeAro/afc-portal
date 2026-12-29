/**
 * AFC-1476 Dec 2026 batch 12 contract:
 * - Telegram daily/weekly reports use bold section headings and no ring emoji
 * - Youth officer create/update accept the shared acting status
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('Telegram report and weekly formatting', () => {
  const report = read('apps/web/server/utils/pastor-report.ts')

  it('wraps daily and weekly headings and subheadings in Telegram HTML bold', () => {
    assert.match(report, /function escapeTelegramHtml\(value: string\): string/)
    assert.match(report, /function telegramBold\(value: string\): string/)
    assert.match(report, /return `<b>\$\{escapeTelegramHtml\(value\)\}<\/b>`/)
    assert.match(report, /const head = telegramBold\(/)
    assert.match(report, /celebrationBlock\(\s*'🎂 Birthdays'/)
    assert.match(report, /telegramBold\('📊 Last 12 months'\)/)
    assert.match(report, /telegramBold\('📅 Upcoming events \(next 7 days\)'\)/)
  })

  it('uses a heart instead of a wedding ring and escapes dynamic HTML', () => {
    assert.match(report, /celebrationBlock\(\s*'❤️ Wedding anniversaries'/)
    assert.doesNotMatch(report, /💍/)
    assert.match(report, /escapeTelegramHtml\(line\.branchName\)/)
    assert.match(report, /escapeTelegramHtml\(`\$\{line\.title\}\$\{turning\}`\)/)
    assert.match(report, /escapeTelegramHtml\(event\.title\)/)
  })

  it('sends reports with Telegram HTML parse mode from bot and cron', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(
      bot,
      /sendTelegramChatMessage\(token, chatId, renderPastorReport\(report\), \{\s*parse_mode: 'HTML',/,
    )
    const cron = read('apps/web/server/api/cron/pastor-report.post.ts')
    assert.match(cron, /\{ parse_mode: 'HTML' \}/)
    const telegram = read('apps/web/server/utils/telegram.ts')
    assert.match(telegram, /extra: Record<string, unknown> = \{\}/)
    assert.match(
      telegram,
      /body: JSON\.stringify\(\{ chat_id: chatId, text: chunk, \.\.\.extra \}\)/,
    )
  })

  it('removes the wedding-ring emoji from the group anniversary greeting too', () => {
    const templates = read('packages/shared/src/group-announcements.ts')
    assert.doesNotMatch(templates, /💍/)
    assert.match(templates, /❤️ \*Happy Wedding Anniversary!\*/)
  })
})

describe('Youth officer acting status', () => {
  it('accepts every shared status, including acting, when creating or updating', () => {
    const shared = read('packages/shared/src/youth-trackers.ts')
    assert.match(
      shared,
      /YOUTH_OFFICER_STATUSES = \['active', 'acting', 'inactive'\] as const/,
    )
    const create = read('apps/web/server/api/youth/officers/index.post.ts')
    assert.match(create, /YOUTH_OFFICER_STATUSES/)
    assert.match(create, /status: z\.enum\(YOUTH_OFFICER_STATUSES\)\.default\('active'\)/)
    const update = read('apps/web/server/api/youth/officers/[id].patch.ts')
    assert.match(update, /YOUTH_OFFICER_STATUSES/)
    assert.match(
      update,
      /status: z\.enum\(YOUTH_OFFICER_STATUSES\)\.or\(z\.literal\(''\)\)\.optional\(\)/,
    )
    assert.match(update, /!== 'inactive'/)
    const migration = read(
      'services/directus/schema/migrations/20261218_0199_youth_feedback_purse_reports.sql',
    )
    assert.match(migration, /CHECK \(status IN \('active', 'acting', 'inactive'\)\)/)
  })
})
