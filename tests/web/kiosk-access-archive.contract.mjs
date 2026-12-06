import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('kiosk QR opens the browser, not just a code', () => {
  for (const route of [
    'apps/web/server/api/events/[id]/devices.post.ts',
    'apps/web/server/api/events/[id]/devices/[deviceId]/pairing.post.ts',
  ]) {
    it(`${route} encodes the full pairing URL in the QR`, () => {
      const src = codeOf(route)
      assert.match(src, /pairingPath/)
      assert.match(src, /public\?\.siteUrl/)
      assert.match(src, /qrSvgForText\(/)
      assert.doesNotMatch(src, /pairingQrSvg: qrSvgForText\(code\)/)
    })
  }
})

describe('kiosk per-device access: open kiosk vs staff-only', () => {
  it('the migration adds open_access default-open plus the archived status', () => {
    const src = codeOf(
      'services/directus/schema/migrations/20261206_0128_device_access_archive.sql',
    )
    assert.match(src, /open_access boolean NOT NULL DEFAULT true/)
    assert.match(src, /'pending', 'active', 'retired', 'archived'/)
  })

  it('the rollback re-homes archived rows before shrinking the status set', () => {
    const src = codeOf(
      'services/directus/schema/migrations/rollback/20261206_0128_device_access_archive.down.sql',
    )
    assert.match(src, /SET status = 'retired' WHERE status = 'archived'/)
  })

  it('the check-in route refuses a closed tablet with a kiosk-mapped code', () => {
    const src = codeOf('apps/web/server/api/events/[id]/check-in.post.ts')
    assert.match(src, /device\.open_access === false/)
    assert.match(src, /code: 'device_closed'/)
  })

  it('the kiosk maps device_closed to staff-sign-in copy', () => {
    const src = codeOf('apps/web/pages/events/[id]/kiosk.vue')
    assert.match(src, /device_closed/)
    assert.match(src, /needs staff sign-in/)
  })

  it('the device patch route accepts an access flip without a label', () => {
    const src = codeOf(
      'apps/web/server/api/events/[id]/devices/[deviceId]/index.patch.ts',
    )
    assert.match(src, /open_access: z\.boolean\(\)\.optional\(\)/)
    assert.match(src, /value\.label !== undefined \|\| value\.open_access !== undefined/)
  })
})

describe('retired devices archive out of sight, never delete', () => {
  it('only retired rows archive, and archived is terminal', () => {
    const archive = codeOf(
      'apps/web/server/api/events/[id]/devices/[deviceId]/archive.post.ts',
    )
    assert.match(archive, /row\.status !== 'retired'/)
    assert.match(archive, /device_not_retired/)
    assert.match(archive, /status: 'archived'/)
    for (const route of [
      'apps/web/server/api/events/[id]/devices/[deviceId]/pairing.post.ts',
      'apps/web/server/api/events/[id]/devices/[deviceId]/re-enroll.post.ts',
      'apps/web/server/api/events/[id]/devices/[deviceId]/retire.post.ts',
    ]) {
      assert.match(codeOf(route), /device_archived/, route)
    }
  })

  it('the registry hides archived rows behind an explicit toggle', () => {
    const src = codeOf('apps/web/pages/events/[id].vue')
    assert.match(src, /showArchivedDevices/)
    assert.match(src, /visibleDevices/)
    assert.match(src, /status !== 'archived'/)
    assert.match(src, /Archive/)
    assert.match(src, /archiveDevice/)
  })
})
