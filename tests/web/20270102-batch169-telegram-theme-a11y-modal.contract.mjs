/**
 * Batch 169 contract — Telegram dynamic theme + client photo previews,
 * modal Enter-submit/focus, and remaining accessibility live-region/contrast.
 *
 * Run: node --test tests/web/20270102-batch169-telegram-theme-a11y-modal.contract.mjs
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

describe('batch 169 — Telegram themeParams and photo previews', () => {
  it('follows Telegram themeParams and reacts to themeChanged', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    for (const text of [
      'themeParams?:',
      'colorScheme?:',
      'onEvent?:',
      'offEvent?:',
      'TELEGRAM_THEME_VARS',
      'syncTelegramTheme',
      'handleTelegramThemeChanged',
      "'themeChanged'",
      'telegramThemeStyle',
      "'afc-telegram-themed': telegramThemed",
    ]) {
      assert.ok(app.includes(text), `Telegram app includes ${text}`)
    }
    const css = read('apps/web/assets/css/main.css')
    for (const text of [
      '.afc-telegram-themed',
      '--tg-secondary-bg',
      '--tg-section-bg',
      '--tg-hint',
      '--tg-button',
      '--tg-destructive',
    ]) {
      assert.ok(css.includes(text), `CSS includes ${text}`)
    }
  })

  it('compresses picked photos client-side, previews them and releases URLs', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    for (const text of [
      'interface MiniPickedPhoto',
      'compressMiniPhoto',
      'createImageBitmap',
      'canvas.toBlob',
      'prepareMiniPhotos',
      'acceptMiniPhotoPick',
      'URL.createObjectURL',
      'URL.revokeObjectURL',
      'releasePickedPhotos',
      'item.previewUrl',
      'item.file.name',
      'Preparing photos…',
    ]) {
      assert.ok(app.includes(text), `Telegram app includes ${text}`)
    }
    assert.match(app, /form\.append\('photos', item\.file\)/)
    assert.match(app, /releasePickedPhotos\(youthPhotos\.value\)/)
    assert.match(app, /releasePickedPhotos\(quarterlyPhotos\.value\)/)
    assert.match(app, /:src="item\.previewUrl"/)
  })
})

describe('batch 169 — modal Enter submit and command palette focus', () => {
  const modalForms = [
    ['BlessingFormModal.vue', 'blessing-form'],
    ['ServiceFormModal.vue', 'service-form'],
    ['AttendanceFormModal.vue', 'attendance-capture-form'],
    ['RegistrationManageModal.vue', 'registration-manage-form'],
    ['CelebrationFormModal.vue', 'celebration-form'],
    ['RegistrationCreateModal.vue', 'registration-create-form'],
    ['RegistrationGroupModal.vue', 'registration-group-form'],
    ['HouseholdFormModal.vue', 'household-form'],
    ['WelfareFormModal.vue', 'welfare-form'],
    ['YouthProfileFormModal.vue', 'youth-profile-form'],
    ['EventFormModal.vue', 'event-form'],
    ['PeopleFormModal.vue', 'people-form'],
    ['VisitorFormModal.vue', 'visitor-form'],
    ['ExamResultModal.vue', 'exam-result-form'],
    ['CampusStudentCreateModal.vue', 'campus-student-form'],
    ['RegistrationSendModal.vue', 'registration-send-form'],
    ['CandidateChecklistTemplateModal.vue', 'checklist-template-form'],
    ['CandidateChecklistModal.vue', 'candidate-checklist-form'],
    ['EventAccommodationPanel.vue', 'event-room-form'],
  ]

  it('connects footer submit buttons to forms so Enter submits modals', () => {
    for (const [file, formId] of modalForms) {
      const src = read(`apps/web/components/${file}`)
      assert.ok(src.includes(`id="${formId}"`), `${file} has form id ${formId}`)
      assert.ok(
        src.includes(`form="${formId}"`),
        `${file} footer submit references ${formId}`,
      )
      assert.match(src, /type="submit"/, `${file} has a submit button`)
    }
  })

  it('restores and traps focus in the command palette', () => {
    const palette = codeOf('apps/web/components/CommandPalette.vue')
    for (const text of [
      'returnFocusEl',
      'document.activeElement',
      'target?.isConnected',
      'target.focus()',
      'trapPaletteFocus',
      'ref="dialogEl"',
      "event.key === 'Tab'",
      'last.focus()',
      'first.focus()',
    ]) {
      assert.ok(palette.includes(text), `CommandPalette includes ${text}`)
    }
  })
})

describe('batch 169 — live regions, contrast and readable tiny text', () => {
  it('adds status live regions to shared loading states', () => {
    for (const rel of [
      'apps/web/components/AnnualReportWorkspace.vue',
      'apps/web/components/FeedbackList.vue',
      'apps/web/components/FinanceRealWeekly.vue',
      'apps/web/components/TelegramCoordinateTool.vue',
      'apps/web/pages/member/index.vue',
      'apps/web/pages/attendance/weekly/index.vue',
      'apps/web/pages/finance/formulas.vue',
      'apps/web/pages/youth/trackers/undergraduate.vue',
    ]) {
      const src = read(rel)
      assert.ok(src.includes('role="status"'), `${rel} has a status live region`)
      assert.ok(src.includes('aria-live="polite"'), `${rel} has a polite live region`)
    }
  })

  it('raises light-mode gray-300 contrast and the smallest text sizes', () => {
    const css = read('apps/web/assets/css/main.css')
    assert.match(
      css,
      /html:not\(\.dark\) \.text-gray-400,\s*html:not\(\.dark\) \.text-gray-300/,
    )
    assert.match(css, /\.text-\\\[9px\\\],\s*\.text-\\\[10px\\\],\s*\.text-\\\[11px\\\]/)
    assert.match(css, /font-size: 0\.75rem/)
  })
})
