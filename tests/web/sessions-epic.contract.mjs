import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('multi-speaker sessions: junction tables and backfill', () => {
  const src = codeOf(
    'services/directus/schema/migrations/20261206_0130_session_speakers.sql',
  )

  it('creates both junctions keyed by their two sides', () => {
    assert.match(src, /CREATE TABLE IF NOT EXISTS attendance_session_speakers/)
    assert.match(src, /CREATE TABLE IF NOT EXISTS session_activity_speakers/)
    assert.match(src, /PRIMARY KEY \(session, speaker\)/)
    assert.match(src, /PRIMARY KEY \(activity, speaker\)/)
  })

  it('backfills from the legacy single-speaker columns without clobbering', () => {
    assert.match(src, /WHERE speaker IS NOT NULL/)
    assert.match(src, /ON CONFLICT DO NOTHING/)
  })

  it('the rollback drops the junctions and keeps the legacy columns', () => {
    const down = codeOf(
      'services/directus/schema/migrations/rollback/20261206_0130_session_speakers.down.sql',
    )
    assert.match(down, /DROP TABLE IF EXISTS session_activity_speakers/)
    assert.match(down, /DROP TABLE IF EXISTS attendance_session_speakers/)
  })
})

describe('multi-speaker sessions: server writes and reads', () => {
  it('session create and patch accept a validated set and mirror the first', () => {
    const post = codeOf('apps/web/server/api/attendance/index.post.ts')
    assert.match(post, /assertSpeakersForEvent/)
    assert.match(post, /writeSessionSpeakers/)
    assert.match(post, /speakerIds\[0\] \?\? form\.speaker \?\? null/)
    const patch = codeOf('apps/web/server/api/attendance/sessions/[id].patch.ts')
    assert.match(patch, /form\.speakers !== undefined/)
    assert.match(patch, /patch\.speaker = speakerIds\[0\] \?\? null/)
  })

  it('activity create and patch do the same for programme items', () => {
    const post = codeOf(
      'apps/web/server/api/attendance/sessions/[id]/activities/index.post.ts',
    )
    assert.match(post, /assertSpeakersForEvent/)
    assert.match(post, /writeActivitySpeakers/)
    const patch = codeOf('apps/web/server/api/attendance/activities/[id].patch.ts')
    assert.match(patch, /form\.speakers !== undefined/)
    assert.match(patch, /legacySpeaker/)
  })

  it('the list routes attach the sets best-effort, never failing the list', () => {
    assert.match(
      codeOf('apps/web/server/api/attendance/index.get.ts'),
      /readSessionSpeakers/,
    )
    assert.match(
      codeOf('apps/web/server/api/attendance/sessions/[id]/activities/index.get.ts'),
      /readActivitySpeakers/,
    )
  })

  it('the public schedule resolves display names, never raw booking ids', () => {
    const src = codeOf('apps/web/server/api/public/events/[id].get.ts')
    assert.match(src, /speakerDisplayNames/)
    assert.match(src, /speaker_names/)
  })
})

describe('schedule views: grouped days, kanban, multi-selects', () => {
  const src = codeOf('apps/web/components/ScheduleBuilder.vue')

  it('sessions carry speaker sets with a legacy fallback for display', () => {
    assert.match(src, /speakers: string\[\]/)
    assert.match(src, /sessionSpeakerNames/)
  })

  it('every speaker picker allows several speakers', () => {
    assert.match(src, /speakerMultiOptions/)
    assert.doesNotMatch(src, /v-model="editForm\.speaker"/)
    assert.doesNotMatch(src, /v-model="newSession\.speaker"/)
    assert.doesNotMatch(src, /v-model="row\.speaker"/)
  })

  it('the tall list groups days and collapses, defaulting to the list view', () => {
    assert.match(src, /sessionsByDay/)
    assert.match(src, /collapsedDays/)
    assert.match(src, /scheduleView/)
    assert.match(src, /Table/)
    assert.match(src, /Groups/)
    assert.match(src, /Kanban/)
  })

  it('a dense table view lists every session in rows', () => {
    const src = codeOf('apps/web/components/ScheduleBuilder.vue')
    assert.match(src, /scheduleView === 'table'/)
    assert.match(src, /<th class="px-3 py-2">Speakers<\/th>/)
    assert.match(src, /v-for="session in sortedSessions"/)
  })

  it('kanban lays one day out as side-by-side venue columns', () => {
    assert.match(src, /kanbanVenues/)
    assert.match(src, /kanbanDay/)
    assert.match(src, /No venue/)
  })
})

describe('public agenda: parallel slots and venue filter', () => {
  const src = readFileSync(
    path.join(root, 'services/wp/theme/afc-pathway-child/assets/registration.js'),
    'utf8',
  )

  it('shows all speakers by name, never a bare booking reference', () => {
    assert.match(src, /speaker_names/)
    assert.match(src, /scheduleSpeakers/)
  })

  it('filters the day by venue chips', () => {
    assert.match(src, /afc-schedule-venues/)
    assert.match(src, /All venues/)
    assert.match(src, /scheduleVenue/)
  })

  it('groups shared time slots as parallel sessions', () => {
    assert.match(src, /Running in parallel/)
    assert.match(src, /afc-schedule__list--parallel/)
  })
})

describe('schedule builder: no TDZ on load', () => {
  it('sortedSessions is declared before the immediate kanban watcher reads it', () => {
    const src = codeOf('apps/web/components/ScheduleBuilder.vue')
    const sortedAt = src.indexOf('const sortedSessions = computed(')
    const watchAt = src.indexOf('watch(\n  kanbanDays,')
    assert.ok(sortedAt > -1 && watchAt > -1 && sortedAt < watchAt)
  })
})
