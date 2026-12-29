import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Policy planning parity (board request Dec 2026).
 *
 * The role matrix in @afc/shared is the source of truth a feature must plan
 * against BEFORE it ships: a route whose requireCan() names a (collection,
 * action) the matrix has no grant for means the Directus policy was never
 * designed — exactly the class of 403 that reached staff when the finance
 * records policy row was missing. This contract fails at PR time when a new
 * route file introduces an unplanned pair.
 *
 * Enforcement partners: scripts/ops/policy-parity-audit.mjs (live DB audit,
 * weekly timer) proves the Directus policy rows exist; this contract proves
 * the code planned against the matrix in the first place.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (full.endsWith('.ts')) out.push(full)
  }
  return out
}

const collectionsSrc = readFileSync(
  path.join(root, 'packages/shared/src/collections.ts'),
  'utf8',
)
const COLLECTIONS = {}
for (const match of collectionsSrc.matchAll(/(\w+):\s*'(\w+[_\w]*)'/g)) {
  COLLECTIONS[match[1]] = match[2]
}

const matrixSrc = readFileSync(
  path.join(root, 'packages/shared/src/role-matrix.ts'),
  'utf8',
)
// The matrix spells actions as module-level constants (ALL, CRU, RU, CR, CU,
// R, U, C, NONE) inside cell arrays — parse those tokens per collection block.
const ACTION_TOKENS = {
  ALL: ['create', 'read', 'update', 'delete'],
  CRU: ['create', 'read', 'update'],
  RU: ['read', 'update'],
  CR: ['create', 'read'],
  CU: ['create', 'update'],
  R: ['read'],
  U: ['update'],
  C: ['create'],
  NONE: [],
}
const knownPairs = new Set()
for (const blockMatch of matrixSrc.matchAll(
  /\[COLLECTIONS\.(\w+)\]:\s*\{[\s\S]*?\n  \},/g,
)) {
  const key = blockMatch[1]
  const table = COLLECTIONS[key]
  if (!table) continue
  for (const cellMatch of blockMatch[0].matchAll(
    /:\s*\[\s*([A-Z_]+(?:\s*,\s*[A-Z_]+)*)\s*,/g,
  )) {
    const tokens = cellMatch[1].split(',').map((token) => token.trim())
    for (const token of tokens) {
      for (const action of ACTION_TOKENS[token] ?? []) {
        knownPairs.add(`${table}|${action}`)
      }
    }
  }
}

describe('policy planning parity', () => {
  it('every route requireCan pair is planned in the role matrix', () => {
    const apiRoot = path.join(root, 'apps/web/server/api')
    const unplanned = []
    for (const file of walk(apiRoot)) {
      const src = readFileSync(file, 'utf8')
      for (const match of src.matchAll(
        /requireCan\(\s*scope,\s*(?:COLLECTIONS\.(\w+)|'([\w_]+)'),\s*'(\w+)'/g,
      )) {
        const collection = match[1] ? COLLECTIONS[match[1]] : match[2]
        const pair = `${collection}|${match[3]}`
        if (!knownPairs.has(pair)) {
          unplanned.push(`${path.relative(root, file)} -> ${pair}`)
        }
      }
    }
    assert.deepEqual(
      unplanned,
      [],
      'Routes gate (collection, action) pairs the role matrix does not plan. ' +
        'Add the pair to role-matrix.ts (with the intended scope) so the ' +
        'policy design is reviewed, then the weekly parity audit proves the ' +
        'Directus row exists. Unplanned:\n  ' +
        unplanned.join('\n  '),
    )
  })
})
