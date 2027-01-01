/**
 * AFC-1476 Dec 2026 batch 50 contract:
 * - Telegram event resource downloads and participant vCards use short-lived
 *   signed GET URLs handed to Telegram.WebApp.downloadFile/openLink because
 *   blob/anchor downloads do not work in Telegram's in-app browser.
 * - The mini app uses a colourful section/tab theme so sections are visually
 *   distinct instead of blending into white.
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

describe('Telegram attendee downloads work outside blob URLs', () => {
  it('signs short-lived download claims with the session secret', () => {
    const util = codeOf('apps/web/server/utils/telegram-attendee-download.ts')
    assert.match(util, /createHmac\('sha256', secretOf\(event\)\)/)
    assert.match(util, /TTL_MS = 20 \* 60 \* 1000/)
    assert.match(util, /purpose: 'attendee-download'/)
    assert.match(util, /timingSafeEqual/)
    assert.match(util, /claim\.exp < Date\.now\(\)/)
    assert.match(util, /export function signAttendeeDownload/)
    assert.match(util, /export function verifyAttendeeDownload/)
    assert.match(util, /export function attendeeDownloadUrl/)
    assert.match(util, /token=\$\{encodeURIComponent\(token\)\}/)
  })

  it('resources list returns signed download URLs and file route accepts token auth', () => {
    const list = codeOf('apps/web/server/api/telegram/mini/attendee/resources.get.ts')
    assert.match(list, /signAttendeeDownload\(event, \{/)
    assert.match(list, /kind: 'resource'/)
    assert.match(list, /attendeeDownloadUrl/)
    assert.match(list, /download_url: downloadUrl/)
    const file = codeOf(
      'apps/web/server/api/telegram/mini/attendee/resources/file.get.ts',
    )
    assert.match(file, /verifyAttendeeDownload\(event, downloadToken\)/)
    assert.match(file, /claim\.kind !== 'resource'/)
    assert.match(file, /invalid_download_token/)
    assert.match(file, /findAttendeeEventAccess/)
    assert.match(file, /content-disposition/)
    assert.match(file, /visibility: \{ _eq: 'public' \}/)
  })

  it('contact scan returns a signed vCard URL and vCard route streams text/vcard', () => {
    const contact = codeOf('apps/web/server/api/telegram/mini/attendee/contact.post.ts')
    assert.match(contact, /signAttendeeDownload\(event, \{/)
    assert.match(contact, /kind: 'contact'/)
    assert.match(contact, /\/api\/telegram\/mini\/attendee\/contact\/vcard/)
    assert.match(contact, /vcard_url: vcardUrl/)
    assert.match(contact, /loadAttendeeContactDetails/)
    const vcard = codeOf(
      'apps/web/server/api/telegram/mini/attendee/contact/vcard.get.ts',
    )
    assert.match(vcard, /verifyAttendeeDownload\(event, downloadToken\)/)
    assert.match(vcard, /claim\.kind !== 'contact'/)
    assert.match(vcard, /findAttendeeEventAccess/)
    assert.match(vcard, /BEGIN:VCARD/)
    assert.match(vcard, /END:VCARD/)
    assert.match(vcard, /text\/vcard; charset=utf-8/)
    assert.match(vcard, /content-disposition/)
    assert.match(vcard, /attachment; filename/)
  })

  it('mini app hands signed URLs to Telegram WebApp downloadFile/openLink', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /downloadFile\?:/)
    assert.match(page, /openLink\?:/)
    assert.match(page, /function openTelegramDownload/)
    assert.match(page, /tg\?\.downloadFile/)
    assert.match(page, /tg\.downloadFile\(\{ url, file_name: filename \}/)
    assert.match(page, /tg\.openLink\?\.\(url\)/)
    assert.match(page, /if \(resource\.download_url\)/)
    assert.match(page, /function attendeeResourceFilename/)
    assert.match(page, /if \(contact\.vcard_url\)/)
    assert.match(page, /openTelegramDownload\(contact\.vcard_url, filename\)/)
    assert.match(page, /download_url\?: string \| null/)
    assert.match(page, /vcard_url\?: string \| null/)
  })
})

describe('Telegram mini app colourful section theme', () => {
  it('defines a distinct colour theme per section and binds it in the dashboard', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /interface SectionTheme/)
    assert.match(page, /const SECTION_THEMES: SectionTheme\[\] = \[/)
    assert.match(page, /from-rose-500 to-orange-500/)
    assert.match(page, /from-emerald-500 to-teal-500/)
    assert.match(page, /from-sky-500 to-blue-600/)
    assert.match(page, /from-violet-500 to-purple-600/)
    assert.match(page, /from-fuchsia-500 to-pink-500/)
    assert.match(page, /function sectionTheme\(key: string\): SectionTheme/)
    assert.match(page, /sectionTheme\(section\.key\)\.card/)
    assert.match(page, /sectionTheme\(section\.key\)\.iconBox/)
    assert.match(page, /sectionTheme\(section\.key\)\.tile/)
    assert.match(page, /sectionTheme\(section\.key\)\.tileIcon/)
    assert.match(page, /bg-gradient-to-b from-sky-100 via-indigo-50 to-amber-100/)
    assert.match(page, /bg-gradient-to-r from-indigo-700 via-indigo-700 to-emerald-700/)
    assert.match(page, /from-emerald-50 to-teal-100/)
    assert.match(page, /from-amber-50 via-white to-orange-100/)
    assert.match(page, /from-cyan-50 via-white to-sky-50/)
    assert.match(page, /from-emerald-50 via-white to-teal-50/)
    assert.match(page, /from-violet-50 via-white to-fuchsia-50/)
  })
})
