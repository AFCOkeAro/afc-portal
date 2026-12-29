/**
 * AFC-1476 Dec 2026 batch 29 contract:
 * - The production Caddyfile serves the live office.afcokearo.org host (the
 *   portal domain cutover), redirects the retired afc host to it, and keeps
 *   same-origin framing so Telegram mini-app modules can embed.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('production Caddyfile matches the live office host cutover', () => {
  it('serves office.afcokearo.org with same-origin framing', () => {
    const caddy = read('services/directus/Caddyfile')
    assert.match(caddy, /http:\/\/office\.afcokearo\.org \{/)
    assert.match(
      caddy,
      /http:\/\/office\.afcokearo\.org \{[\s\S]*?reverse_proxy web:3000[\s\S]*?X-Frame-Options "SAMEORIGIN"[\s\S]*?\n\}/,
    )
    assert.doesNotMatch(caddy, /X-Frame-Options "DENY"/)
  })

  it('redirects the retired afc host to office', () => {
    const caddy = read('services/directus/Caddyfile')
    assert.match(
      caddy,
      /http:\/\/afc\.afcokearo\.org \{\s*\n\s*redir https:\/\/office\.afcokearo\.org\{uri\} permanent/,
    )
  })
})
