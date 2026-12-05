/**
 * Multi-select query values — shared filter contract.
 *
 * List pages send multi-picks as repeated keys (?branch=a&branch=b) or
 * comma-joined values (?branch=a,b). The helper normalises both to a
 * deduped array, drops empties, and — when an allowlist is given — fails
 * closed with the caller's code instead of silently unfiltering.
 *
 * Run: node --test tests/web/multi-query-values.contract.mjs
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

// portal.ts throws via the Nuxt global; stub it for the contract.
globalThis.createError = (opts = {}) => {
  const error = new Error(opts.statusMessage ?? 'error')
  error.statusCode = opts.statusCode ?? 500
  error.data = opts.data
  return error
}

const { multiQueryValues } = await import('../../apps/web/server/utils/portal.ts')

describe('multiQueryValues', () => {
  it('accepts single values, arrays and comma-joined lists', () => {
    assert.deepEqual(multiQueryValues('a'), ['a'])
    assert.deepEqual(multiQueryValues(['a', 'b']), ['a', 'b'])
    assert.deepEqual(multiQueryValues('a,b'), ['a', 'b'])
    assert.deepEqual(multiQueryValues(['a,b', 'c']), ['a', 'b', 'c'])
  })

  it('trims, drops empties and dedupes', () => {
    assert.deepEqual(multiQueryValues(' a ,,a, b '), ['a', 'b'])
    assert.deepEqual(multiQueryValues(''), undefined)
    assert.deepEqual(multiQueryValues([]), undefined)
    assert.deepEqual(multiQueryValues(undefined), undefined)
  })

  it('rejects unknown values when an allowlist is given', () => {
    assert.deepEqual(multiQueryValues('male,female', { allowed: ['male', 'female'] }), [
      'male',
      'female',
    ])
    assert.throws(
      () =>
        multiQueryValues('male,bogus', {
          allowed: ['male', 'female'],
          code: 'invalid_gender',
          message: 'gender must be male or female',
        }),
      (error) => error.statusCode === 400 && error.data?.code === 'invalid_gender',
    )
  })

  it('passes anything through without an allowlist', () => {
    assert.deepEqual(multiQueryValues('anything-at-all'), ['anything-at-all'])
  })
})
