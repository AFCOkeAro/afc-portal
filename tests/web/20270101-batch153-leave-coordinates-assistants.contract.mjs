import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 153 — leave types, Telegram phone coordinates and role assistants', () => {
  it('limits leave types to Annual, Sick and Other with migration 0312', () => {
    const shared = read('packages/shared/src/schemas/office.ts')
    assert.ok(
      shared.includes("export const LEAVE_TYPES = ['annual', 'sick', 'other'] as const"),
    )
    assert.ok(!shared.includes("'compassionate'"))
    assert.ok(!shared.includes("'study',"))
    assert.ok(!shared.includes("'unpaid'"))
    has('apps/web/pages/leave.vue', "other: 'Other'")
    assert.ok(!read('apps/web/pages/leave.vue').includes('Compassionate'))
    const telegram = read('apps/web/pages/telegram/app.vue')
    for (const label of ["label: 'Annual'", "label: 'Sick'", "label: 'Other'"]) {
      assert.ok(telegram.includes(label), `Telegram leave options include ${label}`)
    }
    assert.ok(!telegram.includes("value: 'compassionate'"))
    assert.ok(!telegram.includes("value: 'unpaid'"))

    const migration =
      'services/directus/schema/migrations/20270101_0312_leave_types_annual_sick_other.sql'
    has(migration, "SET leave_type = 'other'")
    has(migration, "leave_type IN ('annual', 'sick', 'other')")
    has(migration, 'DROP CONSTRAINT IF EXISTS leave_requests_type_allowed')
    has(
      'services/directus/schema/migrations/rollback/20270101_0312_leave_types_annual_sick_other.down.sql',
      "CHECK (leave_type IN ('annual', 'sick', 'compassionate', 'study', 'unpaid', 'other'))",
    )
  })
})

describe('batch 153 — Telegram coordinates and role assistants', () => {
  it('adds Telegram phone-location capture for missing church, BSC, school and household coordinates', () => {
    const migration =
      'services/directus/schema/migrations/20270101_0313_outreach_location_coordinates.sql'
    has(migration, 'geo_lat numeric')
    has(migration, 'geo_lng numeric')
    has(migration, 'directus_fields')
    has(
      'services/directus/schema/migrations/rollback/20270101_0313_outreach_location_coordinates.down.sql',
      'DROP COLUMN IF EXISTS geo_lat',
    )
    const get = read('apps/web/server/api/telegram/mini/coordinates.get.ts')
    for (const text of [
      '/items/branches',
      '/items/bible_study_centres',
      '/items/outreach_locations',
      '/items/households',
      'hasUsableCoordinates',
      'households_allowed',
    ]) {
      assert.ok(get.includes(text), `coordinates GET includes ${text}`)
    }
    const post = read('apps/web/server/api/telegram/mini/coordinates.post.ts')
    for (const text of [
      "z.enum(['branch', 'bsc', 'school', 'household'])",
      'insideNigeria',
      'coordinates_already_set',
      'household_coordinates_forbidden',
      'geo_lat: latitude',
      'geo_lng: longitude',
      'patch: { latitude, longitude }',
    ]) {
      assert.ok(post.includes(text), `coordinates POST includes ${text}`)
    }
  })

  it('renders the Telegram coordinate capture tool with phone location and school-visit action', () => {
    has('apps/web/utils/geolocation.ts', 'navigator.geolocation.getCurrentPosition')
    const tool = read('apps/web/components/TelegramCoordinateTool.vue')
    for (const text of [
      'Set missing coordinates',
      'Use my location',
      'getPhoneLocation',
      'Churches',
      'Bible Study Centre',
      'Schools',
      'Households',
    ]) {
      assert.ok(tool.includes(text), `coordinate tool includes ${text}`)
    }
    const sections = read('apps/web/server/utils/telegram-mini-sections.ts')
    has('apps/web/server/utils/telegram-mini-sections.ts', "tab: 'coordinates'")
    has('apps/web/server/utils/telegram-mini-sections.ts', 'canSetCoordinates')
    has('apps/web/server/utils/telegram-mini-access.ts', 'canSetCoordinates')
    has('apps/web/server/api/telegram/mini.get.ts', 'canSetCoordinates')
    const app = read('apps/web/pages/telegram/app.vue')
    for (const text of [
      'TelegramCoordinateTool',
      "activeTab === 'coordinates'",
      'Set this school location from my phone',
      'setSelectedSchoolLocation',
      'has_coordinates',
    ]) {
      assert.ok(app.includes(text), `Telegram app includes ${text}`)
    }
    has('apps/web/server/api/telegram/mini/avs-weekly-report.get.ts', 'has_coordinates')
  })

  it('supports assistants on Usher/Treasurer leadership roles with limited capture access', () => {
    const migration =
      'services/directus/schema/migrations/20270101_0314_leadership_role_assistants.sql'
    has(migration, 'assistant_person uuid REFERENCES people(id) ON DELETE SET NULL')
    has(migration, 'GRANT SELECT (assistant_person)')
    has(migration, 'directus_fields')
    has(
      'services/directus/schema/migrations/rollback/20270101_0314_leadership_role_assistants.down.sql',
      'leadership assistant assignments exist',
    )
    const modules = read('apps/web/server/utils/position-modules.ts')
    for (const text of [
      "key: 'assistant_usher'",
      "key: 'assistant_treasurer'",
      "assistant_usher: ['weekly_attendance']",
      "assistant_treasurer: ['finance_weekly']",
      'assistant_person',
      'assistant_treasurer',
      'assistant_usher',
    ]) {
      assert.ok(modules.includes(text), `position modules include ${text}`)
    }
    has('packages/shared/src/schemas/leadership.ts', 'leadershipRoleAssistantSchema')
    const endpoint = read('apps/web/server/api/leadership/roles/assistant.post.ts')
    for (const text of [
      'assistant_requires_head',
      'assistant_role_unsupported',
      'assistant_out_of_scope',
      'assistant_same_as_head',
      'assistant_person: form.person',
    ]) {
      assert.ok(endpoint.includes(text), `assistant endpoint includes ${text}`)
    }
    has('apps/web/server/utils/leadership-roles.ts', 'assistant_person_name')
    has('apps/web/server/utils/person-scope.ts', 'assistant_person')
    has('apps/web/server/utils/person-leadership.ts', 'Assistant ${baseLabel}')
    const ui = read('apps/web/components/HierarchyProfileView.vue')
    for (const text of [
      'roleSupportsAssistant',
      'openAssistantModal',
      '/api/leadership/roles/assistant',
      'Add assistant',
      'Remove assistant',
      'Weekly Remittances & Cash Certificate',
    ]) {
      assert.ok(ui.includes(text), `leadership UI includes ${text}`)
    }
    has('apps/web/server/utils/telegram-mini-sections.ts', "section.key !== 'usher'")
  })
})
