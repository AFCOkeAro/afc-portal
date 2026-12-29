/**
 * AFC-1476 batch 114: WordPress event registration forwards gender.
 *
 * The public WordPress form collects gender for the membership step, but the
 * event payload posted to the portal /api/register omitted it. Once the portal
 * schema required male/female, every WordPress event registration failed with
 * "Please check: gender". This contract guards the forwarding field.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 114 — WordPress event payload forwards registrant gender', () => {
  it('includes gender in the portal event registration payload', () => {
    const functions = read('services/wp/theme/afc-pathway-child/functions.php')
    const block = functions.match(/\$event_payload\s*=\s*array\((.*?)\);/s)
    assert.ok(block, 'event payload block exists')
    assert.match(block[1], /'gender'\s*=>\s*\$gender/)
    assert.match(block[1], /'registrant_first_name'\s*=>\s*\$first/)
    assert.match(block[1], /'registrant_last_name'\s*=>\s*\$last/)
  })

  it('keeps the WordPress membership payload and form gender controls', () => {
    const functions = read('services/wp/theme/afc-pathway-child/functions.php')
    const membership = functions.match(/\$membership_payload\s*=\s*array\((.*?)\);/s)
    assert.ok(membership, 'membership payload block exists')
    assert.match(membership[1], /'gender'\s*=>\s*\$gender/)
    const form = read(
      'services/wp/theme/afc-pathway-child/patterns/modern-registration.php',
    )
    assert.match(form, /name="gender"\s+value="male"/)
    assert.match(form, /name="gender"\s+value="female"/)
  })

  it('still rejects missing gender in portal registration validation', () => {
    const schema = read('packages/shared/src/schemas/registration.ts')
    assert.match(schema, /gender: z\.enum\(\['male', 'female'\]/)
  })
})
