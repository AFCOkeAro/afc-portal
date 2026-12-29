/**
 * AFC-1476 Dec 2026 batch 118 contract:
 * - Event organisers with writable registration access can reprint badges and
 *   allocate/change participant rooms in the member organiser workspace, with
 *   the accommodation panel endpoints accepting member-only collaborators after
 *   the server-side collaborator gate (read-only areas still fail closed).
 * - The Telegram badge scanner adds organizer-gated badge reprint and
 *   room allocation/change actions, returning active rooms and live free beds.
 * - The Admin backend can undo a check-in, restoring Confirmed and clearing
 *   all check-in attribution fields.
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

describe('member organiser badge reprint and room allocation', () => {
  it('checks collaborator access before a role-scoped event read and still refuses read-only areas', () => {
    const src = codeOf('apps/web/server/utils/event-access.ts')
    assert.match(
      src,
      /export async function requireEventArea\([\s\S]*?if \(can\(scope, fallback\.collection, fallback\.action\)\) return\s*\n\s*const access = await collaboratorAccess\(event, scope, eventId\)/,
    )
    assert.match(src, /if \(!access\.areas\.includes\(area\)\)/)
    assert.match(src, /if \(access\.readOnly\.includes\(area\)\)/)
    assert.match(src, /organiser_area_read_only/)
    assert.doesNotMatch(
      src,
      /await findScopedItem\(event, scope, 'events', eventId, \{ fields: \['id'\] \}\)/,
    )
  })

  it('accommodation reads use the server token and allow assigned organisers outside branch hints', () => {
    const src = codeOf('apps/web/server/utils/accommodation.ts')
    assert.match(src, /collaboratorHasArea/)
    assert.match(src, /scope: organiserAssigned \? \{\} : eventScopeFilter\(scope\)/)
    assert.match(src, /\{ \.\.\.scope, token \},\s*\n?\s*'departments'/)
    assert.match(src, /await requireAccommodationAccess\(event, scope, eventId, 'read'\)/)
  })

  it('organiser workspace adds reprint badge and the accommodation panel for writable registration', () => {
    const src = codeOf('apps/web/pages/organiser/events/[id].vue')
    assert.match(src, /EventAccommodationPanel/)
    assert.match(src, /canWrite\('registration'\)\s*&&\s*\n?\s*event\?\.is_residential/)
    assert.match(src, /async function reprintBadge\(row: OrgRegistration\)/)
    assert.match(
      src,
      /\/api\/organiser\/events\/\$\{id\}\/registrations\/\$\{row\.id\}\/badge-reprint/,
    )
    assert.match(src, /label="Reprint badge"/)
    assert.match(src, /reprintBadge\(r\)/)
    assert.match(src, /toggleCheckIn\(r\)/)
    assert.match(src, /Read-only registrations/)
  })

  it('organiser check-in undo clears check_in_device as well as the other check-in fields', () => {
    const src = codeOf(
      'apps/web/server/api/organiser/events/[id]/registrations/[registrationId].patch.ts',
    )
    assert.match(src, /body\.checked_in_at = null/)
    assert.match(src, /body\.check_in_method = null/)
    assert.match(src, /body\.check_in_device = null/)
    assert.match(src, /body\.checked_in_by = null/)
    assert.match(
      src,
      /requireOrganiserArea\(access\.areas, 'registration', access\.readOnly\)/,
    )
  })

  it('ships an organiser-gated badge reprint route using the shared queue helper', () => {
    const rel =
      'apps/web/server/api/organiser/events/[id]/registrations/[registrationId]/badge-reprint.post.ts'
    assert.ok(existsSync(path.join(root, rel)))
    const src = codeOf(rel)
    assert.match(src, /getOrganiserEventAccess\(event, id\)/)
    assert.match(
      src,
      /requireOrganiserArea\(access\.areas, 'registration', access\.readOnly\)/,
    )
    assert.match(src, /String\(existing\.data\.event \?\? ''\) !== id/)
    assert.match(src, /enqueueBadgePrintJob\(event, token/)
    assert.match(src, /reprint: parsed\.data\.reprint !== false/)
    assert.match(src, /source: parsed\.data\.reprint === false \? 'staff' : 'reprint'/)
    assert.match(src, /throwStoreUnavailable\(error, 'event_print_jobs', '0189'\)/)
  })

  it('shared badge print helper snapshots the current room and handles reprints', () => {
    const src = codeOf('apps/web/server/utils/event-badge-print.ts')
    assert.match(src, /export async function enqueueBadgePrintJob/)
    assert.match(src, /print_job_not_checked_in/)
    assert.match(src, /print_job_ticket_missing/)
    assert.match(src, /roomForRegistration\(event, String\(reg\.id\)\)/)
    assert.match(src, /const refreshQueuedRoom/)
    assert.match(src, /is_reprint: input\.reprint/)
    assert.match(src, /source: input\.source/)
    assert.match(src, /requested_by: input\.requestedBy/)
    assert.match(src, /room_code: room\?\.room_code \?\? null/)
    assert.match(src, /room_name: room\?\.name \?\? null/)
  })
})

describe('Telegram scanner badge reprint and room allocation/change', () => {
  it('GET returns active rooms with live occupied/free counts for the selected event', () => {
    const src = codeOf('apps/web/server/api/telegram/mini/badge-scanner.get.ts')
    assert.match(src, /interface RoomRow/)
    assert.match(src, /interface RoomAllocationRow/)
    assert.match(
      src,
      /filter: \{ event: \{ _eq: selectedEvent \}, status: \{ _eq: 'active' \} \}/,
    )
    assert.match(src, /\/items\/event_room_allocations/)
    assert.match(src, /String\(row\.status \?\? 'allocated'\) === 'cancelled'/)
    assert.match(src, /occupiedByRoom/)
    assert.match(src, /free_beds/)
    assert.match(src, /rooms,/)
  })

  it('authorizes scanner actions for writable event organisers or staff scanner scope', () => {
    const src = codeOf('apps/web/server/utils/telegram-badge-scanner.ts')
    assert.match(src, /export async function requireTelegramScannerEvent/)
    assert.match(src, /access\.organiserRegistrationEventIds\.includes\(eventId\)/)
    assert.match(src, /!access\.staffScanBadges && !organiserAssigned/)
    assert.match(src, /organiser_area_forbidden/)
    assert.match(src, /canAccessPrivateEvent/)
    assert.match(src, /event_private_forbidden/)
    assert.match(src, /branch_out_of_scope/)
    assert.match(src, /\['published', 'closed'\]/)
  })

  it('reprint route requires scanner access and queues a reprint for the event registration', () => {
    const rel = 'apps/web/server/api/telegram/mini/badge-scanner/reprint.post.ts'
    assert.ok(existsSync(path.join(root, rel)))
    const src = codeOf(rel)
    assert.match(src, /verifyTelegramMiniRequest\(event\)/)
    assert.match(src, /resolveTelegramMiniAccess\(event, chatId\)/)
    assert.match(src, /if \(!access\.canScanBadges\)/)
    assert.match(
      src,
      /requireTelegramScannerEvent\(event, token, access, parsed\.data\.event\)/,
    )
    assert.match(src, /enqueueBadgePrintJob\(event, token/)
    assert.match(src, /reprint: true/)
    assert.match(src, /source: 'reprint'/)
    assert.match(src, /String\(registration\.event \?\? ''\) !== parsed\.data\.event/)
  })

  it('room route allocates or moves with active-room, capacity and eligibility checks', () => {
    const rel = 'apps/web/server/api/telegram/mini/badge-scanner/room.post.ts'
    assert.ok(existsSync(path.join(root, rel)))
    const src = codeOf(rel)
    assert.match(src, /verifyTelegramMiniRequest\(event\)/)
    assert.match(src, /resolveTelegramMiniAccess\(event, chatId\)/)
    assert.match(src, /if \(!access\.canScanBadges\)/)
    assert.match(src, /requireTelegramScannerEvent\(event, token, access, form\.event\)/)
    assert.match(src, /registration_cancelled/)
    assert.match(src, /room_closed/)
    assert.match(src, /room_full/)
    assert.match(src, /room_ineligible/)
    assert.match(src, /eligibilityIssuesForRoom\(room, person, referenceDate\)/)
    assert.match(src, /eventEligibilityDate\(event, token, form\.event\)/)
    assert.match(src, /loadEligibilityRegistrations\(event, token, form\.event/)
    assert.match(src, /current\) \{\s*\n\s*const updated = await directusFetch/)
    assert.match(src, /method: 'PATCH'/)
    assert.match(src, /method: 'POST'/)
    assert.match(src, /allocated_by: allocatedBy/)
  })

  it('Telegram mini app renders reprint and room allocate/change controls', () => {
    const src = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(src, /interface MiniScannerRoom/)
    assert.match(src, /const scannerRooms = ref<MiniScannerRoom\[\]>\(\[\]\)/)
    assert.match(src, /scannerRoomLabel/)
    assert.match(src, /async function reprintScannerBadge/)
    assert.match(src, /async function allocateScannerRoom/)
    assert.match(src, /\/api\/telegram\/mini\/badge-scanner\/reprint/)
    assert.match(src, /\/api\/telegram\/mini\/badge-scanner\/room/)
    assert.match(src, /Reprint badge/)
    assert.match(src, /Allocate room/)
    assert.match(src, /Change room/)
    assert.match(src, /scannerResult\.registration/)
    assert.match(src, /changeScannerEvent/)
  })
})

describe('Admin backend undo check-in', () => {
  it('ships a registration-area-gated undo route restoring Confirmed and clearing attribution', () => {
    const rel = 'apps/web/server/api/events/[id]/check-in/undo.post.ts'
    assert.ok(existsSync(path.join(root, rel)))
    const src = codeOf(rel)
    assert.match(src, /requireEventArea\(event, scope, id, 'registration'/)
    assert.match(src, /collection: 'event_registrations'/)
    assert.match(src, /action: 'update'/)
    assert.match(src, /findScopedItem\(event, scope, 'events', id/)
    assert.match(src, /String\(current\.registration_status \?\? ''\) !== 'attended'/)
    assert.match(src, /not_checked_in/)
    assert.match(src, /registration_status: 'confirmed'/)
    assert.match(src, /checked_in_at: null/)
    assert.match(src, /check_in_method: null/)
    assert.match(src, /check_in_device: null/)
    assert.match(src, /checked_in_by: null/)
  })

  it('admin event UI exposes undo check-in in the list, menu and check-in desk', () => {
    const src = codeOf('apps/web/pages/events/[id].vue')
    assert.match(src, /async function undoCheckIn\(registration: RegistrationRow\)/)
    assert.match(src, /async function undoDeskCheckIn\(\)/)
    assert.match(src, /\/api\/events\/\$\{id\}\/check-in\/undo/)
    assert.match(src, /label: 'Undo check-in'/)
    assert.match(src, /label="Undo check-in"/)
    assert.match(src, /@click="undoCheckIn\(registration\)"/)
    assert.match(src, /@click="undoDeskCheckIn"/)
    assert.match(src, /registration_id: registration\.id/)
    assert.match(src, /registration_id: badge\.registrationId/)
  })
})
