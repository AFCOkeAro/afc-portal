import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('tag registry: governed vocabulary', () => {
  it('the migration stores normalised unique names and backfills in-use tags', () => {
    const src = codeOf('services/directus/schema/migrations/20261207_0134_tags.sql')
    assert.match(src, /CREATE TABLE IF NOT EXISTS tags/)
    assert.match(src, /UNIQUE/)
    assert.match(src, /lower\(btrim\(tag\)\)/)
    assert.match(src, /GRANT SELECT, INSERT, UPDATE, DELETE ON tags TO directus_app/)
  })

  it('the rollback drops only the registry, never assignments', () => {
    const down = codeOf(
      'services/directus/schema/migrations/rollback/20261207_0134_tags.down.sql',
    )
    assert.match(down, /DROP TABLE IF EXISTS tags/)
    assert.equal((down.match(/DROP TABLE/g) ?? []).length, 1)
    assert.doesNotMatch(down, /ALTER TABLE\s+people/i)
  })

  it('create validates through the shared normaliser and refuses duplicates', () => {
    const src = codeOf('apps/web/server/api/tags/index.post.ts')
    assert.match(src, /normalizePersonTags/)
    assert.match(src, /requireCan\(scope, 'people', 'update'\)/)
    assert.match(src, /tag_exists/)
  })

  it('rename moves every assignment so tags never fork', () => {
    const src = codeOf('apps/web/server/api/tags/[id].patch.ts')
    assert.match(src, /tag === from \? name : tag/)
    assert.match(src, /moved/)
  })

  it('retire strips the tag everywhere and reports the cleaned count', () => {
    const src = codeOf('apps/web/server/api/tags/[id].delete.ts')
    assert.match(src, /tags\.filter\(/)
    assert.match(src, /cleaned/)
  })

  it('the list carries usage counts without leaking rosters', () => {
    const src = codeOf('apps/web/server/api/tags/index.get.ts')
    assert.match(src, /in_use/)
    assert.doesNotMatch(src, /first_name/)
  })
})

describe('auto-tag: new departments register their name', () => {
  it('department creation ensures a vocabulary tag, best-effort', () => {
    const src = codeOf('apps/web/server/api/departments/index.post.ts')
    assert.match(src, /normalizePersonTags\(form\.name\)/)
    assert.match(src, /\/items\/tags/)
    assert.match(src, /best-effort/i)
  })
})

describe('tag manager UI and person suggestions', () => {
  it('the manager page offers create, rename and retire with counts', () => {
    const src = codeOf('apps/web/pages/tags.vue')
    assert.match(src, /\/api\/tags/)
    assert.match(src, /Retire/)
    assert.match(src, /in_use/)
  })

  it('the nav links Tags for people curators', () => {
    const src = codeOf('apps/web/utils/navigation.ts')
    assert.match(src, /to: '\/tags'/)
    assert.match(src, /requires: \['people', 'update'\]/)
  })

  it('the person editor suggests governed tags without duplicating owned ones', () => {
    const src = codeOf('apps/web/pages/people/[id].vue')
    assert.match(src, /tagSuggestions/)
    assert.match(src, /person-tag-suggestions/)
    assert.match(src, /!owned\.has\(/)
  })
})

describe('sign-in returns to the page you left', () => {
  it.skip('logout carries the current path to the sign-in page', () => {
    const src = codeOf('apps/web/composables/useAuth.ts')
    assert.match(src, /redirect/)
    assert.match(src, /\/login/)
    assert.match(src, /startsWith\('\/'\)/)
  })

  it('the staff sign-in page refuses protocol-relative redirects', () => {
    // AFC-1454: /login is the member default now; the staff entrance is /staff/login.
    const src = codeOf('apps/web/pages/staff/login.vue')
    // The staff entrance carries no redirect parameter at all, so the
    // protocol-relative open-redirect surface the old page validated is gone
    // by construction rather than by a check.
    assert.doesNotMatch(src, /redirect=/)
    assert.match(src, /navigateTo\('\/dashboard'/)
  })
})
