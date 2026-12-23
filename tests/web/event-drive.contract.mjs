/**
 * Batch 61 contract — per-event Event Drive (internal planning folders)
 * separate from participant Resources, with its own `drive` collaborator area.
 *
 * Run: node --test tests/web/event-drive.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

const MIGRATION =
  'services/directus/schema/migrations/20261223_0263_event_drive_links.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261223_0263_event_drive_links.down.sql'
const UTIL = 'apps/web/server/utils/event-drive.ts'
const PANEL = 'apps/web/components/EventDrivePanel.vue'
const EVENT_PAGE = 'apps/web/pages/events/[id].vue'
const ORGANISER_PAGE = 'apps/web/pages/organiser/events/[id].vue'

describe('batch 61: Event Drive is connected to each event', () => {
  it('migration creates event_drive_links with an event FK and unique folder per event', () => {
    assert.ok(exists(MIGRATION))
    assert.ok(exists(DOWN))
    const sql = codeOf(MIGRATION)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS event_drive_links/)
    assert.match(sql, /event\s+uuid NOT NULL REFERENCES events\(id\) ON DELETE CASCADE/)
    assert.match(sql, /UNIQUE \(event, folder_id\)/)
    assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON event_drive_links/)
    assert.match(sql, /"drive"/)
    assert.match(sql, /event_collaborators_areas/)
  })

  it('rollback restores the collaborator area check and removes the table', () => {
    const sql = codeOf(DOWN)
    assert.match(sql, /DROP TABLE IF EXISTS event_drive_links/)
    assert.match(sql, /refusing to roll back event_drive_links/)
    assert.match(sql, /DROP CONSTRAINT IF EXISTS event_collaborators_areas/)
    assert.doesNotMatch(sql, /"announcements", "drive"/)
  })

  it('the drive area exists in shared and server collaborator catalogs', () => {
    const shared = codeOf('packages/shared/src/schemas/operations.ts')
    assert.match(shared, /'announcements',\s*'drive'/)
    assert.match(shared, /\.max\(8\)/)
    const access = codeOf('apps/web/server/utils/event-access.ts')
    assert.match(access, /'announcements',\s*'drive'/)
    const patch = codeOf(
      'apps/web/server/api/events/[id]/collaborators/[collaboratorId].patch.ts',
    )
    assert.match(patch, /\.max\(8\)/)
  })

  it('all organiser surfaces label the Event Drive area', () => {
    for (const rel of [
      'apps/web/server/utils/organiser.ts',
      'apps/web/components/OrganisersPanel.vue',
      'apps/web/components/CollaboratorsCard.vue',
      'apps/web/pages/organiser/index.vue',
      'apps/web/pages/organiser/events/[id].vue',
    ]) {
      assert.match(codeOf(rel), /Event Drive/, `${rel} labels Event Drive`)
    }
  })
})

describe('batch 61: access resolution and APIs', () => {
  it('resolver allows scoped staff events readers and collaborator drive area only', () => {
    const src = codeOf(UTIL)
    assert.match(src, /export async function resolveEventDriveAccess/)
    assert.match(src, /can\(scope, 'events', 'read'\)/)
    assert.match(src, /can\(scope, 'events', 'update'\)/)
    assert.match(src, /canAccessPrivateEvent/)
    assert.match(src, /access\.areas\.includes\('drive'\)/)
    assert.match(src, /!access\.readOnly\.includes\('drive'\)/)
    assert.match(src, /event_drive_forbidden/)
    assert.match(src, /export async function listEventDriveLinks/)
    assert.match(src, /export async function fetchEventDriveLink/)
  })

  it('GET/POST/DELETE routes exist and enforce management', () => {
    assert.ok(exists('apps/web/server/api/events/[id]/drive.get.ts'))
    assert.ok(exists('apps/web/server/api/events/[id]/drive.post.ts'))
    assert.ok(exists('apps/web/server/api/events/[id]/drive/[linkId].delete.ts'))
    const get = codeOf('apps/web/server/api/events/[id]/drive.get.ts')
    assert.match(get, /resolveEventDriveAccess/)
    assert.match(get, /listEventDriveLinks/)
    assert.match(get, /can_manage/)
    const post = codeOf('apps/web/server/api/events/[id]/drive.post.ts')
    assert.match(post, /resolveEventDriveAccess/)
    assert.match(post, /if \(!access\.can_manage\)/)
    assert.match(post, /parseDriveFolderId/)
    assert.match(post, /event_drive_link_exists/)
    assert.match(post, /organiser_area_read_only/)
    const del = codeOf('apps/web/server/api/events/[id]/drive/[linkId].delete.ts')
    assert.match(del, /resolveEventDriveAccess/)
    assert.match(del, /if \(!access\.can_manage\)/)
    assert.match(del, /String\(existing\.data\.event\) !== eventId/)
  })

  it('signed Drive browse/file tokens support event drive without breaking library links', () => {
    const payload = codeOf('apps/web/server/utils/drive-access.ts')
    assert.match(payload, /source\?: 'library' \| 'event'/)
    assert.match(payload, /event_id\?: string/)
    const browse = codeOf('apps/web/server/api/drive/browse.get.ts')
    assert.match(browse, /tokenEventId/)
    assert.match(browse, /resolveEventDriveAccess/)
    assert.match(browse, /fetchEventDriveLink/)
    assert.match(browse, /source: 'event',\s*\n?\s*event_id: eventId/)
    assert.match(browse, /driveLinkForFolder/)
    const file = codeOf('apps/web/server/api/drive/file/[id].get.ts')
    assert.match(file, /tokenPayload\?\.source === 'event'/)
    assert.match(file, /resolveEventDriveAccess/)
    assert.match(file, /fetchEventDriveLink/)
    assert.match(file, /driveLinkForFile/)
  })
})

describe('batch 61: UI separation from participant Resources', () => {
  it('EventDrivePanel manages links and browses signed folders', () => {
    const src = codeOf(PANEL)
    assert.match(src, /Event Drive/)
    assert.match(src, /separate from/)
    assert.match(src, /participant Resources/)
    assert.match(src, /\/api\/events\/\$\{props\.eventId\}\/drive/)
    assert.match(src, /api\.post/)
    assert.match(src, /api\.remove/)
    assert.match(src, /\/api\/drive\/browse/)
    assert.match(src, /query\.event = props\.eventId/)
    assert.match(src, /query\.link = selectedLink\.value\.id/)
    assert.match(src, /Add planning folder/)
  })

  it('event workspace has a dedicated Event Drive tab alongside Resources', () => {
    const src = codeOf(EVENT_PAGE)
    assert.match(src, /\{ id: 'materials', label: 'Resources'/)
    assert.match(src, /\{ id: 'drive', label: 'Event Drive'/)
    assert.match(src, /<EventDrivePanel :event-id="id" \/>/)
    assert.match(src, /tab === 'drive'/)
  })

  it('organiser workspace shows Event Drive only when the drive area is granted', () => {
    const src = codeOf(ORGANISER_PAGE)
    assert.match(src, /\{ id: 'drive', area: 'drive', label: 'Event Drive' \}/)
    assert.match(src, /<EventDrivePanel :event-id="id" \/>/)
    assert.match(src, /canArea\('drive'\)|activeTab === 'drive'/)
  })
})
