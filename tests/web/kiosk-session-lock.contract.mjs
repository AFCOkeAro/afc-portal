/**
 * Kiosk session lock contract (Dec 2026).
 *
 * After the initial arrival scan the kiosk remembers the chosen session in
 * this tablet\x27s localStorage and reuses it for every later scan, so the
 * session picker is not shown again. Operators can change or unlock the
 * session from the kiosk surface.
 *
 * Run: node --test tests/web/kiosk-session-lock.contract.mjs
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
    .replace(/\/\/.*/g, '')

const KIOSK = 'apps/web/pages/events/[id]/kiosk.vue'

describe('kiosk session lock after the first arrival scan', () => {
  const src = codeOf(KIOSK)

  it('persists the locked session per event in localStorage', () => {
    assert.match(src, /afc\.kiosk\.session\.v1\.\$\{id\}/)
    assert.match(src, /function readLockedSession/)
    assert.match(src, /function persistLockedSession/)
    assert.match(src, /localStorage\.setItem\(SESSION_LOCK_KEY/)
    assert.match(src, /localStorage\.removeItem\(SESSION_LOCK_KEY\)/)
  })

  it('locks the chosen session after a successful session check-in', () => {
    assert.match(src, /async function pickSession/)
    assert.match(
      src,
      /outcome === \x27success\x27 \|\| outcome === \x27already\x27 \|\| outcome === \x27queued\x27/,
    )
    assert.match(src, /lockSession\(session\)/)
  })

  it('reuses the locked session on later scans without the picker', () => {
    assert.match(
      src,
      /if \(lockedSession\.value\) \{\s*void confirmCheckIn\(\{ \.\.\.query, session_id: lockedSession\.value\.id \}\)/,
    )
    assert.match(src, /function proceedFromConfirm/)
    assert.match(
      src,
      /lockedSession\.value\) \{\s*void confirmCheckIn\(\{ \.\.\.query, session_id: lockedSession\.value\.id \}\)/,
    )
  })

  it('offers change-session and unlock controls', () => {
    assert.match(
      src,
      /type Stage = \x27idle\x27 \| \x27lookup\x27 \| \x27confirm\x27 \| \x27session\x27 \| \x27lock\x27/,
    )
    assert.match(src, /Change session/)
    assert.match(src, /Lock a session/)
    assert.match(src, /Unlock session/)
    assert.match(src, /function unlockSession/)
    assert.match(src, /function openSessionLockPicker/)
  })

  it('drops a stale saved lock when the session list no longer contains it', () => {
    assert.match(src, /function reconcileLockedSession/)
    assert.match(src, /reconcileLockedSession\(\)/)
    assert.match(src, /pickableSessions\.value\.some/)
  })

  it('passes the locked session on candidate-pick check-ins too', () => {
    assert.match(src, /registration_id: candidate\.id/)
    assert.match(
      src,
      /lockedSession\.value \? \{ session_id: lockedSession\.value\.id \} : \{\}/,
    )
  })
})
