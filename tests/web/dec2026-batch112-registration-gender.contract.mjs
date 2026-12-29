import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 112 — registrations require gender', () => {
  it('requires male/female gender in the shared registration schema and public allowlist', () => {
    const schema = read('packages/shared/src/schemas/registration.ts')
    assert.match(schema, /gender: z\.enum\(\['male', 'female'\]/)
    assert.match(schema, /'registrant_last_name',\s*'gender',/)
    assert.match(schema, /Gender is required/)
    const route = read('apps/web/server/api/register.post.ts')
    assert.match(route, /gender: form\.gender/)
  })

  it('adds gender migration 0290 with backfill, constraint and writer grant update', () => {
    const rel =
      'services/directus/schema/migrations/20261225_0290_registration_gender.sql'
    const down =
      'services/directus/schema/migrations/rollback/20261225_0290_registration_gender.down.sql'
    assert.ok(existsSync(path.join(root, rel)))
    assert.ok(existsSync(path.join(root, down)))
    const sql = read(rel)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS gender text/)
    assert.match(sql, /gender IN \('male', 'female'\)/)
    assert.match(sql, /UPDATE event_registrations r/)
    assert.match(sql, /GRANT SELECT \(gender\)/)
    assert.match(sql, /registration_writer/)
    assert.match(sql, /p\.fields \|\| ',gender'/)
  })

  it('adds gender to public, staff and group registration forms and uses registration gender as eligibility fallback', () => {
    const register = read('apps/web/pages/register.vue')
    assert.match(register, /name="gender"/)
    assert.match(register, /Choose male or female to continue/)
    const staff = read('apps/web/components/RegistrationCreateModal.vue')
    assert.match(staff, /label="Gender" required/)
    assert.match(staff, /gender: form\.gender \|\| undefined/)
    const group = read('apps/web/components/RegistrationGroupModal.vue')
    assert.match(group, /gender: member\.gender/)
    assert.match(group, /Choose Male or Female/)
    const identity = read('apps/web/server/utils/registration-identity.ts')
    assert.match(identity, /gender: form\.gender/)
    const eligibility = read('apps/web/server/utils/accommodation-eligibility.ts')
    assert.match(eligibility, /row\.gender === 'male' \|\| row\.gender === 'female'/)
    const accommodation = read('apps/web/server/utils/accommodation.ts')
    assert.match(accommodation, /row\.gender === 'male' \|\| row\.gender === 'female'/)
    const api = read('apps/web/server/api/events/[id]/registrations.post.ts')
    assert.match(api, /gender: parsed\.data\.gender/)
  })
})
