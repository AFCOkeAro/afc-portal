/**
 * AFC-1476 Dec 2026 batch 39 contract:
 * - Member-only accounts with configured Youth modules must only receive the
 *   Youth section, badge-scanner registration, and their assigned organiser /
 *   department/group sections. Shared collection grants such as branches:read
 *   must not open staff Office/Worship/Events/People/portal menus.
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

describe('Telegram member-only sections stay limited to configured modules', () => {
  it('detects member-only accounts independently of youth officer/module status', () => {
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(
      sections,
      /const memberOnlyAccount =\s*!access\.isPastorLeader &&\s*\(access\.roles\.length === 0 \|\|\s*access\.roles\.every\(\(role\) => role === 'none' \|\| role === 'member'\)\)/,
    )
    assert.doesNotMatch(
      sections,
      /const memberOnlyAccount =[\s\S]{0,300}!access\.isYouthOfficer/,
    )
    assert.doesNotMatch(
      sections,
      /const memberOnlyAccount =[\s\S]{0,300}!\(access\.youthModuleKeys\?\.length > 0\)/,
    )
  })

  it('allows only Youth and registration sections for member-only accounts before returning early', () => {
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(
      sections,
      /if \(\s*memberOnlyAccount &&\s*section\.key !== 'registration' &&\s*section\.key !== 'youth' &&\s*section\.key !== 'avs' &&\s*section\.key !== 'usher'\s*\)\s*continue/,
    )
    assert.match(
      sections,
      /const departmentSections = departmentModuleSections\(access\)\s*if \(departmentSections\.length > 0\) sections\.push\(\.\.\.departmentSections\)/,
    )
    assert.match(sections, /if \(memberOnlyAccount\) \{/)
    assert.match(
      read('apps/web/server/utils/telegram-mini-sections.ts'),
      /Shared collection grants/,
    )
  })
})
