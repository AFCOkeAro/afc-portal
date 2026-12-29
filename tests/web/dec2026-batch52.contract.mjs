/**
 * AFC-1476 Dec 2026 batch 52 contract:
 * - Resource managers (event page Resources tab and organiser workspace) can
 *   change the speaker name displayed on any resource via
 *   event_resources.speaker_name_override, without renaming the global person
 *   or event speaker record. Blank clears the override back to the linked
 *   speaker's resolved name.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

const MIGRATION =
  'services/directus/schema/migrations/20261222_0257_resource_speaker_name.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261222_0257_resource_speaker_name.down.sql'

describe('Resource speaker name override storage and APIs', () => {
  it('ships migration 0257 plus idempotent check, grants and rollback', () => {
    assert.ok(exists(MIGRATION))
    assert.ok(exists(DOWN))
    assert.ok(exists('tests/db/188_resource_speaker_name.sql'))
    const sql = codeOf(MIGRATION)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS speaker_name_override text/)
    assert.match(sql, /event_resources_speaker_name_override_check/)
    assert.match(sql, /GRANT SELECT \(speaker_name_override\)/)
    assert.match(sql, /UPDATE \(speaker_name_override\)/)
    assert.match(sql, /directus_permissions/)
    assert.match(sql, /'speaker_name_override' = ANY\(string_to_array\(fields, ','\)\)/)
    const down = codeOf(DOWN)
    assert.match(down, /refusing to roll back resource speaker name overrides/)
    assert.match(down, /DROP COLUMN IF EXISTS speaker_name_override/)
  })

  it('resource lists return override first, then the resolved speaker name', () => {
    const getter = codeOf('apps/web/server/api/events/[id]/resources.get.ts')
    assert.match(getter, /'speaker_name_override'/)
    assert.match(getter, /const override =/)
    assert.match(getter, /speaker_name:\s*\n?\s*override \|\|/)
    const organiser = codeOf('apps/web/server/api/organiser/events/[id].get.ts')
    assert.match(organiser, /speakerDisplayNames/)
    assert.match(organiser, /speaker_name_override/)
    assert.match(organiser, /speaker_name:\s*\n?\s*override \|\|/)
  })

  it('staff and organiser PATCH routes update override after approval', () => {
    const staff = codeOf('apps/web/server/api/events/resources/[id].patch.ts')
    assert.match(staff, /body\.speaker_name_override !== undefined/)
    assert.match(staff, /speaker_name_override: override/)
    assert.match(staff, /Speaker name must be 200 characters or fewer/)
    const organiser = codeOf(
      'apps/web/server/api/organiser/events/[id]/resources/[resourceId].patch.ts',
    )
    assert.match(organiser, /body\.speaker_name_override !== undefined/)
    assert.match(organiser, /patch\.speaker_name_override = value \|\| null/)
    const schema = codeOf('packages/shared/src/schemas/operations.ts')
    assert.match(schema, /speaker_name_override: z\.string\(\)\.trim\(\)\.max\(200\)/)
  })

  it('event and organiser resource UIs edit and save the speaker name', () => {
    const library = codeOf('apps/web/components/ResourceLibrary.vue')
    assert.match(library, /speaker_name_override\?: string \| null/)
    assert.match(library, /function startSpeakerEdit/)
    assert.match(library, /async function saveSpeakerName/)
    assert.match(library, /speaker_name_override: value === '' \? null : value/)
    assert.match(library, /Change speaker name for/)
    assert.match(library, /Speaker: \{\{ item\.speaker_name \|\| 'Add name' \}\}/)
    const organiser = codeOf('apps/web/pages/organiser/events/[id].vue')
    assert.match(organiser, /speaker_name\?: string \| null/)
    assert.match(organiser, /function startResourceSpeakerEdit/)
    assert.match(organiser, /async function saveResourceSpeaker/)
    assert.match(organiser, /speaker_name_override: value === '' \? null : value/)
    assert.match(organiser, /Change speaker name for/)
    assert.match(organiser, /<th class="px-2 py-2 font-medium">Speaker<\/th>/)
  })
})
