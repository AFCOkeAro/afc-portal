/**
 * WordPress registration address geocode guard — contract.
 *
 * The Rebecca Olabisi pin showed Itoki, Cameroon because Photon returned a
 * same-named foreign place and hidden coordinates stayed after manual edits.
 * Ensures the form restricts Photon to Nigeria's bbox, rejects foreign
 * features and clears stale coordinates when any address field is edited.
 *
 * Run: node --test tests/web/wp-address-geocode.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const js = read('services/wp/theme/afc-pathway-child/assets/registration.js')

describe('WordPress address geocode guard', () => {
  it('restricts Photon searches to the Nigeria bounding box', () => {
    assert.match(js, /var NG_BBOX = '2\.5,4\.0,15\.5,14\.0'/)
    assert.match(js, /'&limit=6&lang=en&lat=6\.7&lon=3\.3&bbox=' \+/)
    assert.match(js, /NG_BBOX/)
  })

  it('rejects foreign country codes and out-of-Nigeria coordinates', () => {
    assert.match(js, /function isNigeriaFeature\(feature\)/)
    assert.match(js, /countryCode !== 'NG'/)
    assert.match(js, /country !== 'nigeria'/)
    assert.match(js, /lat >= 4 &&/)
    assert.match(js, /lat <= 14 &&/)
    assert.match(js, /lng >= 2\.5 &&/)
    assert.match(js, /lng <= 15\.5/)
    assert.match(js, /features = \(features \|\| \[\]\)\.filter\(isNigeriaFeature\)/)
    assert.match(js, /if \(!isNigeriaFeature\(feature\)\) return/)
  })

  it('clears hidden coordinates when the address fields are manually edited', () => {
    assert.match(js, /function clearAddressCoords\(\)/)
    assert.match(js, /afc-address-latitude/)
    assert.match(js, /afc-address-longitude/)
    assert.match(js, /Address changed — choose a suggestion again/)
    for (const id of [
      'afc-house-number',
      'afc-street',
      'afc-bus-stop',
      'afc-landmark',
      'afc-lga',
      'afc-city',
      'afc-state',
      'afc-country',
    ]) {
      assert.match(js, new RegExp(`'${id}'`))
    }
    assert.match(js, /field\.addEventListener\('input', clearAddressCoords\)/)
  })
})
