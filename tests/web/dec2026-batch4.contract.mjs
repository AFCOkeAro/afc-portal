/**
 * AFC-1476 Dec 2026 batch 4 contract:
 * - Event rooms can be shared by several departments
 * - Rooms can be assigned manually before the event / before check-in
 * - Thermal badge test print uses a named page with zero margin so the label
 *   is not pushed off the left edge by the global A4 print reset
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('event rooms shared by multiple departments', () => {
  it('adds the department_ids migration and DB suite', () => {
    const migrationPath =
      'services/directus/schema/migrations/20261219_0230_event_room_departments.sql'
    assert.ok(existsSync(path.join(root, migrationPath)))
    assert.ok(existsSync(path.join(root, 'tests/db/175_event_room_departments.sql')))
    const migration = read(migrationPath)
    assert.match(
      migration,
      /ADD COLUMN IF NOT EXISTS department_ids jsonb NOT NULL DEFAULT '\[\]'::jsonb/,
    )
    assert.match(migration, /jsonb_build_array\(department::text\)/)
    assert.match(migration, /event_rooms_department_ids_array/)
  })

  it('normalises multiple department ids and keeps the legacy first department', () => {
    const util = read('apps/web/server/utils/accommodation.ts')
    assert.match(util, /export function normalizeDepartmentIds/)
    assert.match(util, /department_ids: z\.array\(/)
    assert.match(util, /department_ids: departmentIds/)
    assert.match(util, /department: departmentIds\[0\] \?\? null/)
    assert.match(util, /department_names: resolvedDepartmentNames/)
  })

  it('renders a multi-select on the room form and shows every shared department', () => {
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /department_ids\?: string\[\]/)
    assert.match(panel, /department_names\?: string\[\]/)
    assert.match(panel, /v-model="roomForm\.department_ids"/)
    assert.match(panel, /<EntitySelect[\s\S]*?multiple/)
    assert.match(panel, /Departments sharing this room/)
    assert.match(panel, /v-for="departmentName in roomDepartmentNames\(room\)"/)
  })
})

describe('manual pre-event room assignment', () => {
  it('lets staff assign an eligible room directly from the unallocated list', () => {
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /function roomAssignOptions\(person: Unallocated\)/)
    assert.match(panel, /async function assignRoomToPerson\(/)
    assert.match(panel, /registration_ids: \[registrationId\]/)
    assert.match(panel, /Assign a room to \$\{person\.name\}/)
    assert.match(panel, /rooms can be allocated before the event, no check-in/)
  })

  it('does not require check-in before allocating a room', () => {
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(
      panel,
      /\/api\/events\/\$\{props\.eventId\}\/rooms\/\$\{roomId\}\/allocations/,
    )
    const allocationRoute = read(
      'apps/web/server/api/events/[id]/rooms/[roomId]/allocations.post.ts',
    )
    assert.doesNotMatch(allocationRoute, /registration_status: \{ _eq: 'attended' \}/)
    assert.match(allocationRoute, /registration_status: \{ _neq: 'cancelled' \}/)
  })
})

describe('thermal badge test print left edge', () => {
  it('names the badge page and pins it to the root so global A4 margins do not apply', () => {
    const badge = read('apps/web/pages/events/[id]/badge.vue')
    assert.match(badge, /const BADGE_PAGE_NAME = 'afc-badge-label'/)
    assert.match(
      badge,
      /@page \$\{BADGE_PAGE_NAME\} \{ size: \$\{template\.value\.label_width_mm\}mm \$\{template\.value\.label_height_mm\}mm; margin: 0; \}/,
    )
    assert.match(badge, /page: afc-badge-label !important/)
    assert.match(
      badge,
      /\.badge-print__sheet \.badge-layout \{[\s\S]*?margin: 0 !important/,
    )
  })
})
