import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('quick-wins: guardian link and household-from-guardian', () => {
  const src = codeOf('apps/web/pages/people/[id].vue')

  it('resolves the guardian name through the scoped people read, fail-soft', () => {
    assert.match(src, /guardianProfile/)
    assert.match(src, /\/api\/people\/\$\{person\.value\.guardian\}/)
    assert.match(src, /guardianDisplayName/)
  })

  it('links the guardian name to their profile instead of printing a raw id', () => {
    assert.match(src, /`\/people\/\$\{guardianProfile\.id\}`/)
    // The raw id survives only as the fail-soft fallback when the guardian
    // row cannot be read (out of scope, offline) — never as the display.
    assert.match(src, /<span v-else>\{\{ person\.guardian \|\| '—' \}\}<\/span>/)
  })

  it('offers a gated household-from-guardian action when the person is homeless', () => {
    assert.match(src, /createHouseholdFromGuardian/)
    assert.match(src, /households.*create/)
    assert.match(src, /\/api\/households\/\$\{householdId\}\/members/)
    assert.match(src, /person\.guardian && !person\.household/)
  })

  it('reads the new household id from under the response data wrapper', () => {
    // useApi returns the raw body: result.data.id. Reading result.id yields
    // undefined and builds a members URL ending in "undefined".
    assert.match(src, /api\.post<\{ data: \{ id: string \} \}>\('\/api\/households'/)
    assert.match(src, /created\.data\?\.id/)
    assert.match(src, /returned no id/)
  })

  it('links the guardian head as a member unless already homed', () => {
    assert.match(src, /guardianProfile\.value\?\.household/)
    assert.match(src, /linkIds/)
  })
})

describe('quick-wins: blank branch stays blank', () => {
  const src = codeOf('apps/web/components/PeopleFormModal.vue')

  it('never pre-selects the first branch for a new person', () => {
    assert.match(src, /branch: '',/)
    assert.doesNotMatch(src, /branches\[0\]\?\.id/)
  })

  it('editing a blank-branch person shows the placeholder, not a silent assign', () => {
    assert.match(src, /person\.branch \?\? '',/)
  })
})

describe('quick-wins: kiosk pairing code-first and rename-after-pair', () => {
  const eventsPage = codeOf('apps/web/pages/events/[id].vue')
  const renameRoute = codeOf(
    'apps/web/server/api/events/[id]/devices/[deviceId]/index.patch.ts',
  )

  it('the pairing pop-up shows the plain text code with its own copy button', () => {
    assert.match(eventsPage, /devicePairing\?\.code/)
    assert.match(eventsPage, /copyDevicePairingCode/)
    assert.match(eventsPage, /No camera\? Type this code/)
  })

  it('a paired device can be renamed in place without re-enrolling', () => {
    assert.match(eventsPage, /startRename/)
    assert.match(eventsPage, /saveRename/)
    assert.match(eventsPage, /\/api\/events\/\$\{id\}\/devices\/\$\{row\.id\}/)
  })

  it('the rename route is label-only, scoped to the event, update-gated', () => {
    assert.match(renameRoute, /label: z\.string\(\).trim\(\).min\(1/)
    assert.match(renameRoute, /requireCan\(scope, COLLECTIONS\.eventDevices, 'update'\)/)
    assert.match(renameRoute, /event: \{ _eq: id \}/)
    assert.doesNotMatch(renameRoute, /credential_hash|pairing_code_hash|status:/)
  })

  it('a retired device keeps its last label for the audit trail', () => {
    assert.match(renameRoute, /device_retired/)
  })
})
