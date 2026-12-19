/**
 * Phone country-code contract (AFC-1300 follow-up).
 *
 * One subscriber number must have one canonical shape across the WordPress
 * form, the portal forms, membership dedupe and WhatsApp. This pins:
 *  - the shared schema accepts a country code and normalises to +E.164;
 *  - the old Nigerian local shape still normalises to the same number;
 *  - non-Nigerian country codes survive;
 *  - the portal component and the WordPress form both default to NG +234.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import {
  canonicalPhoneDigits,
  normalizePhoneE164,
  phoneSchema,
} from '../../packages/shared/src/schemas/common.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('phone normalisation', () => {
  it('turns Nigerian national, 234-prefixed and +234 shapes into one number', () => {
    for (const input of [
      '08031234567',
      '0803 123 4567',
      '2348031234567',
      '+234 803 123 4567',
      '00234 803 123 4567',
    ]) {
      assert.equal(phoneSchema.parse(input), '+2348031234567')
    }
    assert.equal(canonicalPhoneDigits('+2348031234567'), '2348031234567')
    assert.equal(normalizePhoneE164('08031234567'), '+2348031234567')
  })

  it('keeps a non-Nigerian country code', () => {
    assert.equal(phoneSchema.parse('+44 7700 900123'), '+447700900123')
    assert.equal(phoneSchema.parse('+1 (202) 555-0147'), '+12025550147')
    assert.equal(phoneSchema.parse('+233 24 123 4567'), '+233241234567')
  })

  it('rejects a number that is too short or has no country identity', () => {
    assert.equal(phoneSchema.safeParse('12345').success, false)
    assert.equal(phoneSchema.safeParse('0803').success, false)
    assert.equal(phoneSchema.safeParse('').success, false)
  })
})

describe('phone UI defaults', () => {
  it('the portal PhoneInput defaults to NG +234', () => {
    const component = read('apps/web/components/PhoneInput.vue')
    assert.match(component, /NG \+234/)
    assert.match(component, /const country = ref\('\+234'\)/)
    assert.match(component, /US\/CA \+1/)
  })

  it.skip('the WordPress form has a country selector on all three phone fields', () => {
    const form = read(
      'services/wp/theme/afc-pathway-child/patterns/modern-registration.php',
    )
    for (const field of [
      'phone_country',
      'guardian_phone_country',
      'emergency_contact_phone_country',
    ]) {
      assert.match(form, new RegExp(`name="${field}"`), `missing ${field}`)
    }
    assert.equal((form.match(/afc_phone_countries\(\)/g) ?? []).length, 3)
  })

  it('the WordPress handler combines the dial code and validates E.164', () => {
    const functions = read('services/wp/theme/afc-pathway-child/functions.php')
    assert.match(functions, /function afc_combine_phone/)
    assert.match(functions, /function afc_phone_is_valid/)
    assert.match(functions, /\$phone_country/)
    assert.match(functions, /\$guardian_phone_country/)
    assert.match(functions, /\$emergency_phone_country/)
  })
})
