/**
 * Worker department labels — formatter, parser and Postgres array writer.
 *
 * The register stores each office with its appointment year ("Teacher
 * (2019)", bare "Usher" when the cell holds no year); the approval stamp
 * and the person-profile section must agree on that shape, and text[]
 * writes must ride the '{a,b}' literal Directus accepts.
 *
 * Run: node --test tests/web/worker-roles.contract.mjs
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

const { formatWorkerRoleLabel, parseWorkerRoleLabel, toPostgresTextArray } =
  await import('../../packages/shared/src/worker-roles.ts')

describe('formatWorkerRoleLabel', () => {
  it('attaches a 4-digit appointment year', () => {
    assert.equal(formatWorkerRoleLabel('Teacher', '2019'), 'Teacher (2019)')
  })
  it('leaves the bare role when the cell holds no year', () => {
    assert.equal(formatWorkerRoleLabel('Usher', ''), 'Usher')
    assert.equal(formatWorkerRoleLabel('Pastor', 'ordained'), 'Pastor')
  })
  it('trims the year cell before testing', () => {
    assert.equal(formatWorkerRoleLabel('AVS', ' 2021 '), 'AVS (2021)')
  })
})

describe('parseWorkerRoleLabel', () => {
  it('splits office and appointment year', () => {
    assert.deepEqual(parseWorkerRoleLabel('Teacher (2019)'), {
      role: 'Teacher',
      year: 2019,
    })
  })
  it('returns a null year for bare roles', () => {
    assert.deepEqual(parseWorkerRoleLabel('Usher'), { role: 'Usher', year: null })
  })
  it('round-trips the formatter', () => {
    for (const label of ['Minister (2008)', 'Altar Worker', 'Chorister (2026)']) {
      const parsed = parseWorkerRoleLabel(label)
      assert.equal(
        formatWorkerRoleLabel(
          parsed.role,
          parsed.year == null ? '' : String(parsed.year),
        ),
        label,
      )
    }
  })
})

describe('toPostgresTextArray', () => {
  it('writes the {a,b} literal shape', () => {
    assert.equal(
      toPostgresTextArray(['Teacher (2019)', 'Usher']),
      '{"Teacher (2019)","Usher"}',
    )
  })
  it('escapes quotes and backslashes inside elements', () => {
    assert.equal(toPostgresTextArray(['a"b\\c']), '{"a\\"b\\\\c"}')
  })
  it('writes an empty literal for no roles', () => {
    assert.equal(toPostgresTextArray([]), '{}')
  })
})
