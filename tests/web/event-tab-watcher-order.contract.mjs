/**
 * Event page tab watcher TDZ regression (production `minutesLoading`
 * unhandledRejection on direct loads of ?tab=planning / ?tab=teams).
 *
 * The immediate `watch(tab, ...)` calls loadMinutes/loadTeams, which touch
 * `minutesLoading`/`teamsLoading`. If the watcher runs before those refs are
 * declared, setup crashes with "Cannot access ... before initialization".
 * Pin: every ref the watcher transitively touches is declared above it.
 *
 * Run: node --test tests/web/event-tab-watcher-order.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(path.join(root, 'apps/web/pages/events/[id].vue'), 'utf8')
const lines = src.split('\n')

function lineOf(pattern) {
  const index = lines.findIndex((line) => pattern.test(line))
  assert.notEqual(index, -1, `expected to find ${pattern}`)
  return index
}

describe('event page: immediate tab watcher runs after all tab state', () => {
  const watcher = lines.findIndex(
    (line, i) => line === 'watch(' && lines[i + 1].trim() === 'tab,',
  )
  assert.notEqual(watcher, -1, 'immediate tab watcher found')

  for (const name of [
    'minutesLoading',
    'teamsLoading',
    'flyerLoaded',
    'devicesLoading',
    'handoutsPending',
  ]) {
    const declared = lineOf(new RegExp(`^const ${name} = `))
    assert.ok(
      declared < watcher,
      `${name} (line ${declared + 1}) must be declared before the immediate tab watcher (line ${watcher + 1})`,
    )
  }

  it('watcher still loads every tab lazily', () => {
    const block = lines.slice(watcher, watcher + 20).join('\n')
    for (const call of [
      'loadHandouts()',
      'loadDevices()',
      'loadFlyer()',
      'loadTeams()',
      'loadMinutes()',
    ]) {
      assert.ok(block.includes(call), `tab watcher still calls ${call}`)
    }
  })
})
