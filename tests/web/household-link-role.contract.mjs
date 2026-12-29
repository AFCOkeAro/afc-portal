import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('household link stamps the family role (spouse/child/relative/head)', () => {
  it('the link schema accepts an optional family role', () => {
    const src = codeOf('packages/shared/src/schemas/household.ts')
    assert.match(src, /householdMemberLinkSchema/)
    assert.match(src, /role: householdRoleSchema\.optional\(\)/)
  })

  it('the link route writes household_role and names the head', () => {
    const src = codeOf('apps/web/server/api/households/[id]/members.post.ts')
    assert.match(src, /personBody/)
    assert.match(src, /household_role/)
    assert.match(src, /role === 'head_of_household'/)
    assert.match(src, /household_head: String\(person\.id\)/)
  })

  it('an omitted role keeps the current behaviour', () => {
    const src = codeOf('apps/web/server/api/households/[id]/members.post.ts')
    assert.match(src, /const role = parsed\.data\.role \?\? null/)
    assert.match(src, /current === id && role === null/)
  })

  it('the Link dialog offers the role picker like the head choice', () => {
    const src = codeOf('apps/web/pages/households/[id].vue')
    assert.match(src, /linkRoleOptions/)
    assert.match(src, /Head of household/)
    assert.match(src, /Spouse/)
    assert.match(src, /Relative/)
    assert.match(src, /role\?: string/)
    assert.match(src, /Select a role \(optional\)/)
  })
})
