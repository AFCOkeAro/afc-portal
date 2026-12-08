/**
 * AFC-1429 F4 — Turnstile parity across public write routes.
 *
 * register.post.ts carried a PRIVATE verifyTurnstileIfConfigured; the
 * speaker route was the one public write edge with rate limit + honeypot
 * only. The verifier is now server/utils/turnstile.ts (route-named for the
 * rejection log) and the speaker route + page share the same enforcement.
 * These routes/pages run behind Nitro/Vite, so this suite pins the wiring
 * at source level in the repo's established style — the runtime half
 * (staging curl with a bad token -> 403; with no token -> 400; no secret in
 * prod -> 503) stays with QA re-validation, same concession as
 * public-registration-hardening.contract.mjs records in its own header.
 *
 * Run: node --test tests/web/turnstile-parity-1429.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const util = read('apps/web/server/utils/turnstile.ts')
const register = read('apps/web/server/api/register.post.ts')
const speaker = read('apps/web/server/api/public/speaker-registration.post.ts')
const speakerPage = read('apps/web/pages/speaker/[slug].vue')
const composable = read('apps/web/composables/useTurnstile.ts')

describe('AFC-1429 F4: the verifier is a shared, route-named util', () => {
  it('server/utils/turnstile.ts exists with the fail-closed contract', () => {
    assert.match(util, /export async function verifyTurnstileIfConfigured/)
    assert.match(
      util,
      /bot_verification_unavailable[\s\S]{0,200}503|statusCode: 503[\s\S]{0,400}bot_verification_unavailable/,
      'no secret in production closes the form',
    )
    assert.match(util, /bot_verification_required/, 'no token answers 400')
    assert.match(
      util,
      /bot_verification_failed[\s\S]{0,400}statusCode: 403|statusCode: 403[\s\S]{0,400}bot_verification_failed/,
      'rejected challenge answers 403',
    )
    assert.match(util, /challenges\.cloudflare\.com\/turnstile\/v0\/siteverify/)
  })

  it('the rejection log names the route, never the token', () => {
    assert.match(util, /route,/)
    assert.doesNotMatch(
      util,
      /console\.warn\([\s\S]*?body\.turnstile_token/,
      'no token in logs',
    )
  })

  it('register.post.ts imports the shared util and keeps no private copy', () => {
    assert.match(
      register,
      /import \{ verifyTurnstileIfConfigured \} from '\.\.\/utils\/turnstile'/,
    )
    assert.doesNotMatch(register, /async function verifyTurnstileIfConfigured/)
    assert.match(register, /verifyTurnstileIfConfigured\(event, rawBody, 'register'\)/)
  })

  it('speaker-registration calls the verifier before any write', () => {
    assert.match(
      speaker,
      /import \{ verifyTurnstileIfConfigured \} from '\.\.\/\.\.\/utils\/turnstile'/,
    )
    assert.match(
      speaker,
      /verifyTurnstileIfConfigured\(event, body, 'speaker-register'\)/,
    )
    const verifyIdx = speaker.indexOf(
      "verifyTurnstileIfConfigured(event, body, 'speaker-register')",
    )
    const writeIdx = speaker.indexOf("}>(event, '/items/event_registrations'")
    assert.ok(verifyIdx > -1, 'speaker route verifies')
    assert.ok(
      writeIdx === -1 || verifyIdx < writeIdx,
      'verification runs before the first write',
    )
  })
})

describe('AFC-1429 F4: the speaker page renders the widget and sends the token', () => {
  it('uses the shared useTurnstile composable', () => {
    assert.match(speakerPage, /useTurnstile\(turnstileEl\)/)
    assert.match(composable, /export function useTurnstile/)
    assert.match(composable, /render=explicit/, 'explicit render, like the register page')
  })

  it('mints at submit, refuses empty tokens client-side, and sends turnstile_token', () => {
    assert.match(speakerPage, /await turnstile\.execute\(\)/)
    assert.match(
      speakerPage,
      /turnstile\.enabled && !turnstileToken/,
      'no solved challenge -> no submit',
    )
    assert.match(speakerPage, /turnstile_token: turnstileToken/)
  })

  it('resets the widget so a rejected challenge gets a fresh token', () => {
    assert.match(speakerPage, /turnstile\.reset\(\)/)
  })
})
