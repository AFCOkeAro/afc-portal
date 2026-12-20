/**
 * AFC-1476 Dec 2026 batch 6 contract:
 * - accommodation table view with leader/code/capacity/gender/age/dept + add/edit
 * - room age bands derived from DOB (child/teen/youth 18-35/adult 36+)
 * - multiple registration types per room and eligibility enforced server-side
 * - schedule edit available from table, kanban, timeline and groups
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  effectiveAgeGroup,
  normalizeRoomParticipantCategories,
  roomEligibilityIssues,
} from '../../packages/shared/src/accommodation.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('room table view and leader', () => {
  it('adds migration 0232 and DB suite', () => {
    const file =
      'services/directus/schema/migrations/20261220_0232_room_leader_multi_types.sql'
    assert.ok(existsSync(path.join(root, file)))
    assert.ok(existsSync(path.join(root, 'tests/db/177_room_leader_multi_types.sql')))
    const migration = read(file)
    assert.match(migration, /ADD COLUMN IF NOT EXISTS leader text/)
    assert.match(
      migration,
      /ADD COLUMN IF NOT EXISTS participant_categories jsonb NOT NULL DEFAULT '\[\]'::jsonb/,
    )
    assert.match(migration, /jsonb_build_array\(participant_category\)/)
  })

  it('accommodation panel has card/table views with requested columns and add/edit buttons', () => {
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /roomView = ref<'cards' \| 'table'>/)
    assert.match(panel, /Room \(name \+ building\)/)
    assert.match(panel, /Capacity \/ fill/)
    assert.match(panel, /label="Edit room"/)
    assert.match(panel, /label="Add room"/)
    assert.match(panel, /room\.leader/)
    assert.match(panel, /roomDepartmentText\(room\)/)
    assert.match(panel, /label="Room leader \/ house parent"/)
    assert.match(panel, /v-model="roomForm\.leader"/)
  })

  it('room code, leader, department and capacity table cells render', () => {
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /room\.room_code \|\| '—'/)
    assert.match(panel, /room\.allocated_count }} \/ {{ room\.capacity/)
    assert.match(panel, /genderLabel\(room\.gender\)/)
    assert.match(panel, /ageLabel\(room\.age_group\)/)
  })
})

describe('DOB-based age bands and room eligibility', () => {
  it('uses church bands child/teen/youth 18-35/adult 36+ from DOB', () => {
    const at = '2026-12-25T00:00:00Z'
    assert.equal(effectiveAgeGroup('2015-01-01', 'adult', at), 'child')
    assert.equal(effectiveAgeGroup('2010-01-01', 'adult', at), 'teen')
    assert.equal(effectiveAgeGroup('1999-08-11', 'adult', at), 'youth')
    assert.equal(effectiveAgeGroup('1990-07-26', 'youth', at), 'adult')
    assert.equal(effectiveAgeGroup(null, 'youth', at), 'youth')
  })

  it('rejects wrong gender, wrong derived age band and wrong registration type', () => {
    const at = '2026-12-25T00:00:00Z'
    const ebenezer = {
      gender: 'male',
      age_group: 'adult',
      participant_category: 'volunteer',
      participant_categories: ['volunteer'],
    }
    const oluwatobi = {
      gender: 'male',
      date_of_birth: '1990-07-26',
      age_group: 'youth',
      participant_category: 'volunteer',
      extra_categories: [],
    }
    const tanimowo = {
      gender: 'male',
      date_of_birth: '1999-08-11',
      age_group: 'adult',
      participant_category: 'volunteer',
      extra_categories: [],
    }
    assert.deepEqual(roomEligibilityIssues({ room: ebenezer, person: oluwatobi, at }), [])
    const tanIssues = roomEligibilityIssues({ room: ebenezer, person: tanimowo, at })
    assert.ok(
      tanIssues.some((issue) => /youth/.test(issue)),
      'Tanimowo is derived youth',
    )
    const wrongGender = roomEligibilityIssues({
      room: ebenezer,
      person: { ...oluwatobi, gender: 'female' },
      at,
    })
    assert.ok(wrongGender.some((issue) => /Gender/.test(issue)))
    const wrongType = roomEligibilityIssues({
      room: ebenezer,
      person: { ...oluwatobi, participant_category: 'participant', extra_categories: [] },
      at,
    })
    assert.ok(wrongType.some((issue) => /Registration type/.test(issue)))
    const multiAllowed = roomEligibilityIssues({
      room: { ...ebenezer, participant_categories: ['speaker', 'volunteer'] },
      person: {
        ...oluwatobi,
        participant_category: 'participant',
        extra_categories: ['speaker'],
      },
      at,
    })
    assert.deepEqual(multiAllowed, [])
  })

  it('allows multiple registration types per room in UI/backend', () => {
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /v-model="roomForm\.participant_categories"/)
    const field = panel.slice(
      panel.indexOf('Registration types (optional)'),
      panel.indexOf('Departments sharing this room (optional)'),
    )
    assert.match(field, /<EntitySelect/)
    assert.match(field, /:items="registrationTypeOptions"/)
    assert.match(field, /\bmultiple\b/)
    assert.match(panel, /participant_categories: roomForm\.participant_categories/)
    assert.deepEqual(normalizeRoomParticipantCategories(['volunteer', 'speaker']), [
      'volunteer',
      'speaker',
    ])
    assert.deepEqual(normalizeRoomParticipantCategories([], 'volunteer'), [])
    const util = read('apps/web/server/utils/accommodation.ts')
    assert.match(
      util,
      /participant_categories: z\.array\(z\.enum\(ROOM_REGISTRATION_TYPES\)\)/,
    )
    assert.match(util, /participant_categories: participantCategories/)
    assert.match(util, /effectiveAgeGroup\(dateOfBirth, storedAge, referenceDate\)/)
  })

  it('enforces eligibility server-side on allocate, move and move-all', () => {
    for (const rel of [
      'apps/web/server/api/events/[id]/rooms/[roomId]/allocations.post.ts',
      'apps/web/server/api/events/[id]/allocations/[allocationId].patch.ts',
      'apps/web/server/api/events/[id]/rooms/[roomId]/move-all.post.ts',
    ]) {
      const src = read(rel)
      assert.match(src, /eligibilityIssuesForRoom/, rel)
      assert.match(src, /room_ineligible/, rel)
    }
  })
})

describe('schedule edit in every view', () => {
  it('table, kanban, timeline and groups expose edit and share an edit modal', () => {
    const schedule = read('apps/web/components/ScheduleBuilder.vue')
    const editButtons = schedule.match(/@click="beginEdit\(session\)"/g) ?? []
    assert.ok(
      editButtons.length >= 4,
      'edit controls exist in table, kanban, timeline and groups',
    )
    assert.match(schedule, /title="Edit session"/)
    assert.match(schedule, /:open="editingSession !== null"/)
    assert.match(schedule, /@click="editingSession && saveSession\(editingSession\)"/)
    assert.doesNotMatch(schedule, /v-if="editingSession === session\.id"/)
  })
})
