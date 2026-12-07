/**
 * Recent-registration helpers — pure contract.
 *
 * "New" means the member's own join date when the record carries one, else
 * the day the record was created, so the dashboard lists and the people
 * Recent sort agree on what counts as new. Bulk-imported rows carry no join
 * date and must fall back to creation day rather than vanishing.
 *
 * Run: node --test tests/web/recent-registrations.contract.mjs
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

const { joinDateOf } = await import('../../packages/shared/src/profile-completeness.ts')

describe('joinDateOf', () => {
  it('prefers the membership join date', () => {
    assert.equal(
      joinDateOf({ member_since: '2026-11-02', date_created: '2026-12-06T10:00:00Z' }),
      '2026-11-02',
    )
  })

  it('falls back to the creation day when no join date exists', () => {
    assert.equal(
      joinDateOf({ member_since: null, date_created: '2026-12-06T10:00:00Z' }),
      '2026-12-06',
    )
    assert.equal(
      joinDateOf({ member_since: '', date_created: '2026-12-06' }),
      '2026-12-06',
    )
  })

  it('returns null when neither date is usable', () => {
    assert.equal(joinDateOf({ member_since: null }), null)
    assert.equal(joinDateOf({ member_since: 'not-a-date', date_created: null }), null)
    assert.equal(joinDateOf({}), null)
  })
})
