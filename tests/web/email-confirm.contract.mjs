/**
 * Email confirm tokens — pure contract.
 *
 * Stateless HMAC links (30 days): sign for a person + address, verify
 * back. Dotted addresses, tampering, wrong secrets and expiry all refuse.
 *
 * Run: node --test tests/web/email-confirm.contract.mjs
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

const { signEmailConfirmToken, verifyEmailConfirmToken } =
  await import('../../apps/web/server/utils/email-confirm.ts')

const SECRET = 'test-pepper'

describe('verifyEmailConfirmToken', () => {
  it('round-trips a dotted address', () => {
    const token = signEmailConfirmToken(SECRET, 'person-1', 'Ada.Eze@Example.com')
    assert.deepEqual(verifyEmailConfirmToken(SECRET, token), {
      personId: 'person-1',
      email: 'ada.eze@example.com',
    })
  })
  it('refuses a tampered token', () => {
    const token = signEmailConfirmToken(SECRET, 'person-1', 'a@b.c')
    assert.equal(verifyEmailConfirmToken(SECRET, `${token}x`), null)
  })
  it('refuses the wrong secret', () => {
    const token = signEmailConfirmToken(SECRET, 'person-1', 'a@b.c')
    assert.equal(verifyEmailConfirmToken('other', token), null)
  })
  it('refuses garbage', () => {
    assert.equal(verifyEmailConfirmToken(SECRET, 'not-a-token'), null)
    assert.equal(verifyEmailConfirmToken(SECRET, ''), null)
  })
})
