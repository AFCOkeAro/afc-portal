import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 158 — Telegram quarterly edit, youth uploads and hidden module tiles', () => {
  it('preloads and edits saved quarterly reports with photo previews and delete', () => {
    const get = read('apps/web/server/api/telegram/mini/quarterly-report.get.ts')
    for (const text of [
      'church_quarterly_reports',
      'QUARTERLY_REPORT_FIELDS',
      'loadTelegramReportPhotos',
      'miniBranchInScope',
      'requireQuarterlyMiniAccess',
    ]) {
      assert.ok(get.includes(text), `quarterly GET includes ${text}`)
    }
    has('apps/web/server/utils/telegram-mini-reports.ts', 'canSubmitQuarterlyReport')
    const post = read('apps/web/server/api/telegram/mini/quarterly-report.post.ts')
    for (const text of [
      'readTelegramReportRequest',
      'validateTelegramReportPhotos',
      'assertTelegramReportPhotoCapacity',
      'MAX_TELEGRAM_QUARTERLY_PHOTOS',
      'uploadPhotoFiles',
      'updated from Telegram',
    ]) {
      assert.ok(post.includes(text), `quarterly POST includes ${text}`)
    }
    has('apps/web/server/api/telegram/mini/photo/[id].get.ts', 'requireMiniPhotoAccess')
    has('apps/web/server/api/telegram/mini/photo/[id].delete.ts', 'removePhotoAttachment')
    const page = read('apps/web/pages/telegram/app.vue')
    for (const text of [
      'loadQuarterlyReport',
      'deleteQuarterlyExistingPhoto',
      'quarterlyExistingPhotos',
      'Photos already on this report',
      'Edit church quarterly report',
      'Update quarterly report',
      'photo.previewUrl',
    ]) {
      assert.ok(page.includes(text), `Telegram page includes ${text}`)
    }
  })

  it('mirrors photo uploads and editing on the Telegram youth monthly report', () => {
    const get = read('apps/web/server/api/telegram/mini/youth-report.get.ts')
    for (const text of [
      'youth_monthly_reports',
      'YOUTH_REPORT_FIELDS',
      'loadTelegramReportPhotos',
      'miniBranchInScope',
    ]) {
      assert.ok(get.includes(text), `youth GET includes ${text}`)
    }
    const post = read('apps/web/server/api/telegram/mini/youth-report.post.ts')
    for (const text of [
      'readTelegramReportRequest',
      'validateTelegramReportPhotos',
      'assertTelegramReportPhotoCapacity',
      'MAX_TELEGRAM_YOUTH_PHOTOS',
      "entityType: 'youth_monthly_report'",
      'photos_uploaded',
      'updated from Telegram',
    ]) {
      assert.ok(post.includes(text), `youth POST includes ${text}`)
    }
    const page = read('apps/web/pages/telegram/app.vue')
    for (const text of [
      'loadYouthReport',
      'submitYouthReport',
      'youthExistingPhotos',
      'onYouthPhotoPick',
      'Photos already on this report',
      'Update youth report',
      "form.append('photos'",
    ]) {
      assert.ok(page.includes(text), `Telegram page includes ${text}`)
    }
    const util = read('apps/web/server/utils/telegram-mini-reports.ts')
    for (const text of [
      'readTelegramReportRequest',
      'validateTelegramReportPhotos',
      'assertTelegramReportPhotoCapacity',
      'requireMiniPhotoAccess',
      'PHOTO_MAX_BYTES',
    ]) {
      assert.ok(util.includes(text), `mini report util includes ${text}`)
    }
  })

  it('exposes Office and Communications hidden web modules as Telegram tiles', () => {
    const sections = read('apps/web/server/utils/telegram-mini-sections.ts')
    for (const text of [
      'TELEGRAM_HIDDEN_PORTAL_PATHS',
      "'/minutes'",
      "'/marriage'",
      "'/funerals'",
      "'/transfers'",
      "'/tasks'",
      "'/communications/new'",
      "'/communications/chains'",
      "'/campaigns'",
    ]) {
      assert.ok(sections.includes(text), `mini sections include ${text}`)
    }
    const doc = read('docs/telegram-web-parity-audit.md')
    for (const text of [
      'direct mirrored Telegram tiles',
      'direct Telegram tiles',
      'preload any existing',
    ]) {
      assert.ok(doc.includes(text), `parity doc includes ${text}`)
    }
  })
})
