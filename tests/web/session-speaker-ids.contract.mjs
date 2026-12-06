import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('speaker junctions: single-column keys for Directus', () => {
  it('0131 gives both junctions a surrogate id and keeps the pair unique', () => {
    const src = codeOf(
      'services/directus/schema/migrations/20261206_0131_session_speaker_ids.sql',
    )
    assert.match(
      src,
      /ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid\(\)/,
    )
    assert.match(src, /attendance_session_speakers_pkey PRIMARY KEY \(id\)/)
    assert.match(src, /session_activity_speakers_pkey PRIMARY KEY \(id\)/)
    assert.match(
      src,
      /attendance_session_speakers_pair_unique UNIQUE \(session, speaker\)/,
    )
    assert.match(
      src,
      /session_activity_speakers_pair_unique UNIQUE \(activity, speaker\)/,
    )
  })

  it('the rollback restores the composite keys without data change', () => {
    const down = codeOf(
      'services/directus/schema/migrations/rollback/20261206_0131_session_speaker_ids.down.sql',
    )
    assert.match(down, /PRIMARY KEY \(session, speaker\)/)
    assert.match(down, /PRIMARY KEY \(activity, speaker\)/)
  })
})
