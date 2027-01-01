import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 156 — direct phone-location controls for places, households and people', () => {
  it('supports people alongside branches, BSCs, schools and households', () => {
    const util = read('apps/web/server/utils/portal-coordinates.ts')
    for (const text of [
      "person: 'people'",
      "person: 'Person'",
      'address_latitude',
      'address_longitude',
      'loadPersonItems',
      "value === 'person'",
    ]) {
      assert.ok(util.includes(text), `coordinate utility includes ${text}`)
    }
    const setRoute = read('apps/web/server/api/coordinates/set.post.ts')
    for (const text of [
      'COORDINATE_KINDS',
      'coordinate_update_forbidden',
      'insideNigeria',
      'coordinates_already_set',
      'coordinateLookupScope',
      'coordinatePatchFields',
    ]) {
      assert.ok(setRoute.includes(text), `set endpoint includes ${text}`)
    }
  })

  it('adds a reusable phone-location button on every record surface', () => {
    const button = read('apps/web/components/PhoneLocationButton.vue')
    for (const text of [
      '/api/coordinates/set',
      'getPhoneLocation',
      'overwrite',
      'Location saved from your phone',
      "emit('saved'",
    ]) {
      assert.ok(button.includes(text), `phone location button includes ${text}`)
    }
    const placements = [
      ['apps/web/pages/bscs/[id].vue', 'Set BSC location from my phone'],
      ['apps/web/pages/households/[id].vue', 'Set household location from my phone'],
      ['apps/web/pages/people/[id].vue', 'Set address location from my phone'],
      ['apps/web/pages/avs.vue', 'Set school location from my phone'],
      [
        'apps/web/components/HierarchyProfileView.vue',
        'Set branch location from my phone',
      ],
    ]
    for (const [file, label] of placements) {
      const source = read(file)
      assert.ok(
        source.includes('PhoneLocationButton'),
        `${file} uses PhoneLocationButton`,
      )
      assert.ok(source.includes(label), `${file} includes ${label}`)
    }
    const completion = read('apps/web/components/CoordinateCompletionTool.vue')
    assert.ok(completion.includes('PhoneLocationButton'))
    assert.ok(completion.includes('Use my location'))
    assert.ok(completion.includes("person: 'People'"))
    has('apps/web/server/api/outreach-locations/index.get.ts', "'geo_lat'")
    has('apps/web/server/api/outreach-locations/index.get.ts', "'geo_lng'")
  })

  it('shows the Telegram Set coordinates tile for linked staff accounts too', () => {
    const access = read('apps/web/server/utils/telegram-mini-access.ts')
    assert.ok(
      access.includes('(recipient.personId || recipient.userId) && branches.length > 0'),
    )
  })
})
