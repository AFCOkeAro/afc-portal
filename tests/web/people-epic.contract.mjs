import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('multi-tag registrations: extra_categories', () => {
  it('the migration adds a checked tag array defaulting empty', () => {
    const src = codeOf(
      'services/directus/schema/migrations/20261206_0129_registration_tags.sql',
    )
    assert.match(src, /extra_categories text\[\] NOT NULL DEFAULT '\{\}'/)
    assert.match(src, /'participant', 'speaker', 'senior_friend', 'volunteer'/)
    assert.match(src, /GRANT INSERT \(extra_categories\), UPDATE \(extra_categories\)/)
  })

  it('segments match the primary category or any secondary tag', () => {
    const src = codeOf('packages/shared/src/registration-segments.ts')
    assert.match(src, /extra_categories\?: ParticipantCategory\[\] \| null/)
    assert.match(src, /row\.extra_categories\.includes\(segment\)/)
    assert.match(src, /isParticipantCategoryArray/)
  })

  it('the patch route accepts tags and never duplicates the primary', () => {
    const src = codeOf('apps/web/server/api/events/registrations/[id].patch.ts')
    assert.match(src, /'extra_categories',/)
    assert.match(src, /isParticipantCategoryArray/)
    assert.match(src, /tag !== primary/)
  })

  it('the list, the CSV and the filters carry the tags', () => {
    assert.match(
      codeOf('apps/web/server/api/events/[id].get.ts'),
      /'extra_categories',/,
    )
    assert.match(
      codeOf('apps/web/server/api/events/[id]/registrations.csv.get.ts'),
      /extra_categories\.join\(';'\)/,
    )
    const page = codeOf('apps/web/pages/events/[id].vue')
    assert.match(page, /\+\{\{ PARTICIPANT_CATEGORY_LABELS\[tag\]/)
    assert.match(page, /updateSelectedTags/)
    assert.match(page, /tags\.includes\(category\)/)
  })
})

describe('people merge: duplicates fold into the survivor', () => {
  const src = codeOf('apps/web/server/api/people/merge.post.ts')

  it('is staff-gated on people, registrations and households update', () => {
    assert.match(src, /requireCan\(scope, 'people', 'update'\)/)
    assert.match(src, /requireCan\(scope, 'event_registrations', 'update'\)/)
    assert.match(src, /requireCan\(scope, 'households', 'update'\)/)
  })

  it('moves registrations, guardian links and the household head, then archives', () => {
    assert.match(src, /person: winnerId/)
    assert.match(src, /guardian: winnerId/)
    assert.match(src, /household_head: winnerId/)
    assert.match(src, /status: 'archived'/)
    assert.doesNotMatch(src, /deleteItem|method: 'DELETE'/)
  })

  it('refuses self-merge, an archived winner and a loser holding a login', () => {
    assert.match(src, /merge_same_record/)
    assert.match(src, /merge_winner_archived/)
    assert.match(src, /merge_loser_has_login/)
    assert.match(src, /directus_users/)
  })

  it('the person page offers a confirm-typed merge into the open record', () => {
    const page = codeOf('apps/web/pages/people/[id].vue')
    assert.match(page, /Merge…/)
    assert.match(page, /\/api\/people\/merge/)
    assert.match(page, /winner_id/)
    assert.match(page, /Type MERGE to confirm/)
  })
})
