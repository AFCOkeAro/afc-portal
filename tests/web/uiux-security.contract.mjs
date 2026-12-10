import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('post-login redirect stays same-origin', () => {
  it('rejects absolute and protocol-relative redirect targets', () => {
    const src = codeOf('apps/web/middleware/auth.global.ts')
    assert.match(src, /startsWith\('\/'\)/)
    assert.match(src, /!requested\.startsWith\('\/\/'\)/)
    assert.doesNotMatch(src, /typeof to\.query\.redirect === 'string'\s*\n?\s*\? to\.query\.redirect/)
  })
})

describe('new tabs never inherit opener', () => {
  for (const page of [
    'apps/web/pages/communications/new.vue',
    'apps/web/pages/funerals/[id].vue',
    'apps/web/pages/marriage-cases/[id].vue',
    'apps/web/pages/events/[id].vue',
    'apps/web/pages/attendance/report.vue',
    'apps/web/components/ResourceLibrary.vue',
  ]) {
    it(`${page} marks every _blank link noopener`, () => {
      const src = codeOf(page)
      const blanks = (src.match(/target="_blank"/g) ?? []).length
      assert.ok(blanks > 0, 'page should have _blank links to audit')
      const noopener = (src.match(/rel="noopener"/g) ?? []).length
      assert.ok(
        noopener >= blanks,
        `every _blank needs rel=noopener (${noopener}/${blanks})`,
      )
    })
  }
})

describe('stored resource links are http(s)-only', () => {
  it('shared schema refuses non-web URLs', () => {
    const src = codeOf('packages/shared/src/schemas/operations.ts')
    assert.match(src, /httpUrlSchema/)
    assert.match(src, /https\?:/)
    assert.match(src, /url: httpUrlSchema\.optional\(\)/)
    assert.match(src, /url: httpUrlSchema\.nullable\(\)\.optional\(\)/)
  })

  it('the library renders only web links as links', () => {
    const src = codeOf('apps/web/components/ResourceLibrary.vue')
    assert.match(src, /function isWebLink/)
    assert.match(src, /No link/)
  })
})

describe('server errors never render verbatim', () => {
  it('a central copy table covers known codes', () => {
    const src = codeOf('apps/web/composables/useApi.ts')
    assert.match(src, /ERROR_COPY/)
    assert.match(src, /no_matching_registration/)
    assert.match(src, /function friendlyMessage/)
    assert.match(src, /function displayMessage/)
  })

  it('5xx and offline failures use generic copy', () => {
    const src = codeOf('apps/web/composables/useApi.ts')
    assert.match(src, /Check your connection/)
    assert.match(src, /Try again/)
  })
})

describe('template editing affordances match admin gates', () => {
  it('new/edit buttons render only for writers', () => {
    const src = codeOf('apps/web/pages/communications/templates.vue')
    assert.match(src, /canManageTemplates/)
    assert.match(src, /v-if="canManageTemplates"/)
  })
})
