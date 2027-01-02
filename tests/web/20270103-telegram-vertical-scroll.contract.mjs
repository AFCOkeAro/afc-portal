/**
 * Regression contract: Telegram mini-app pages must stay vertically scrollable.
 *
 * `.afc-telegram-shell` uses overflow-x-hidden, which makes overflow-y compute
 * to auto. Setting overscroll-behavior-y: contain on that wrapper previously
 * trapped vertical swipe scrolling inside the wrapper and froze the page.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const css = readFileSync(path.join(root, 'apps/web/assets/css/main.css'), 'utf8')

describe('Telegram mini app vertical scrolling', () => {
  it('does not trap touch scroll on the Telegram shell wrapper', () => {
    const block = (css.match(/\.afc-telegram-shell\s*\{[^}]*\}/)?.[0] ?? '').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    )
    assert.ok(block, 'afc-telegram-shell rule exists')
    assert.doesNotMatch(block, /overscroll-behavior-y\s*:\s*contain/)
    assert.doesNotMatch(block, /-webkit-overflow-scrolling\s*:\s*touch/)
    assert.match(block, /touch-action:\s*pan-y/)
    assert.doesNotMatch(block, /overflow-y\s*:\s*hidden/)
  })
})
