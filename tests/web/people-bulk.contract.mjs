/**
 * Bulk people helpers — pure contract.
 *
 * The multi-select bar normalises free tags in exactly one place and
 * defaults non-head household roles by age (spouse is never inferred).
 * These pins keep the bulk route, the person page editor and every future
 * writer storing the same shape.
 *
 * Run: node --test tests/web/people-bulk.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { normalizePersonTags, defaultHouseholdRole } =
  await import('../../packages/shared/src/schemas/people-bulk.ts')

describe('normalizePersonTags', () => {
  it('lowercases, trims, dedupes and drops empties', () => {
    assert.deepEqual(normalizePersonTags([' Usher ', 'usher', 'CHOIR', '', '  ']), [
      'usher',
      'choir',
    ])
  })

  it('accepts a comma-separated string', () => {
    assert.deepEqual(normalizePersonTags('Usher, choir ,usher'), ['usher', 'choir'])
  })

  it('drops overlong tags and caps the count', () => {
    const many = Array.from({ length: 30 }, (_, i) => `tag${i}`)
    const tags = normalizePersonTags([...many, 'x'.repeat(41)])
    assert.equal(tags.length, 20)
    assert.ok(!tags.includes('x'.repeat(41)))
  })

  it('returns [] for non-list input', () => {
    assert.deepEqual(normalizePersonTags(null), [])
    assert.deepEqual(normalizePersonTags(undefined), [])
  })
})

describe('defaultHouseholdRole', () => {
  const today = new Date('2026-12-06T00:00:00Z')

  it('puts under-18s as child', () => {
    assert.equal(defaultHouseholdRole('2010-01-01', today), 'child')
  })

  it('puts adults as relative and never infers spouse', () => {
    assert.equal(defaultHouseholdRole('1990-01-01', today), 'relative')
    assert.equal(defaultHouseholdRole(null, today), 'relative')
    assert.equal(defaultHouseholdRole('not-a-date', today), 'relative')
  })
})
