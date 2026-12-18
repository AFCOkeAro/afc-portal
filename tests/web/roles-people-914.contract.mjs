/**
 * AFC-914 contract — Roles People tab: all persons with system roles plus
 * add-person with permission level and coverage.
 *
 * - GET /api/admin/users with no search lists the role holders (staff_role
 *   set and not `none`); search narrows as before. Same area gate, same
 *   fields, never password hashes.
 * - POST /api/admin/users grants access to an EXISTING person profile
 *   (person_id), upgrades an existing No-Access member login or invites a
 *   new Directus login linked to the person, assigns the permission level
 *   and coverage (area/zone/branch, AVS/BSC resolving to the parent branch),
 *   never creates a new person and never handles a password.
 * - People tab auto-loads holders on first visit, shows a coverage column,
 *   and offers an add-person modal with role + coverage pickers and a
 *   read-only modules preview.
 * - No new register or store: AVS/BSC hang off branches, modules derive
 *   from the role matrix, so this stays apps-only with no migration.
 *
 * Run: node --test tests/web/roles-people-914.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')

const GET = 'apps/web/server/api/admin/users/index.get.ts'
const POST = 'apps/web/server/api/admin/users/index.post.ts'
const PATCH = 'apps/web/server/api/admin/users/[id].patch.ts'
const UI = 'apps/web/pages/admin/roles.vue'

describe('AFC-914 holders list', () => {
  it('an empty query lists role holders, not an arbitrary page', () => {
    const src = codeOf(GET)
    assert.match(src, /staff_role: \{ _nnull: true \}/)
    assert.match(src, /staff_role: \{ _neq: 'none' \}/)
    assert.match(src, /sort: 'email'/)
    assert.match(src, /limit: 100/)
  })

  it('search still narrows by name or email with the old page size', () => {
    const src = codeOf(GET)
    assert.match(src, /search,/)
    assert.match(src, /limit: 25/)
  })

  it('keeps the admin access gate and never leaks credentials', () => {
    const src = codeOf(GET)
    assert.match(src, /requireAccessViewer\(event\)/)
    assert.match(
      src,
      /fields: 'id,email,first_name,last_name,staff_role,status,branch,zone,area'/,
    )
    assert.doesNotMatch(src, /password/i)
  })
})

describe('AFC-914 add-person endpoint', () => {
  it('is gated like the assignment PATCH (admin viewer), plus the AFC-1077 super_admin gate', () => {
    const src = codeOf(POST)
    assert.match(src, /requireAccessViewer\(event\)/)
    assert.match(src, /requireSuperAdmin\(event\)/)
    assert.match(src, /staffRole === 'super_admin'/)
  })

  it('requires an existing person profile and a permission level', () => {
    const src = codeOf(POST)
    assert.match(src, /Choose an existing person profile/)
    assert.match(src, /person_id/)
    assert.match(src, /That person profile was not found/)
    assert.match(src, /A staff role is required/)
    assert.match(src, /Add an email address to this person profile/)
    assert.match(src, /\/items\/people\/\$\{personId\}/)
  })

  it('maps built-ins to the seeded Directus roles, like PATCH', () => {
    const src = codeOf(POST)
    assert.match(src, /super_admin: 'Administrator'/)
    assert.match(src, /branch_admin: 'Branch Admin'/)
    assert.match(src, /No Directus role named.*create it on the Roles tab first/)
  })

  it('refuses an existing staff login with a 409, but upgrades a No-Access member login', () => {
    const src = codeOf(POST)
    assert.match(src, /statusCode: 409/)
    assert.match(src, /already_exists/)
    assert.match(src, /MEMBER_NO_ACCESS_ROLE/)
    assert.match(src, /upgraded: Boolean\(login\)/)
    assert.match(src, /person: personId/)
  })

  it('creates the login directly (no UUIDv4-only invite) and sends a set-password link', () => {
    const src = codeOf(POST)
    assert.doesNotMatch(src, /\/users\/invite/)
    assert.match(src, /method: 'POST'/)
    assert.match(src, /staff_role: staffRole/)
    assert.match(src, /branch_ids: branch \? \[branch\] : \[\]/)
    assert.match(src, /zone_ids: zone \? \[zone\] : \[\]/)
    assert.match(src, /person: personId/)
    assert.match(src, /sendAccountSetupLink/)
    assert.match(src, /setup_email_sent/)
    assert.doesNotMatch(src, /password\s*:/i)
    const util = codeOf('apps/web/server/utils/account-setup-link.ts')
    assert.match(util, /purpose: 'staff'/)
    assert.match(util, /member_password_reset_tokens/)
  })

  it('resolves AVS/BSC coverage to the parent branch and refuses conflicts', () => {
    const src = codeOf(POST)
    assert.match(src, /\/items\/outreach_locations\//)
    assert.match(src, /\/items\/bscs\//)
    assert.match(src, /Coverage branches disagree/)
    assert.match(src, /\/items\/branches\//)
    assert.match(src, /\/items\/zones\//)
  })
})

describe('AFC-914 People tab UI', () => {
  it('auto-loads every holder on first visit', () => {
    const src = codeOf(UI)
    assert.match(src, /ensurePeopleLookups/)
    assert.match(src, /holdersLoaded/)
    assert.match(src, /watch\(tab/)
  })

  it('offers a grant-access modal picking an existing profile with role and coverage', () => {
    const src = codeOf(UI)
    assert.match(src, /Grant access to person/)
    assert.match(src, /Existing person profile/)
    assert.match(src, /addPersonOptions/)
    assert.match(src, /profileDisplayName/)
    assert.match(src, /openAdder/)
    assert.match(src, /createUser/)
    assert.match(src, /Permission level \(staff role\)/)
    assert.match(src, /Area coverage/)
    assert.match(src, /Zone coverage/)
    assert.match(src, /Branch coverage/)
    assert.match(src, /AVS coverage/)
    assert.match(src, /BSC coverage/)
  })

  it('previews modules from the role instead of storing them', () => {
    const src = codeOf(UI)
    assert.match(src, /addModules/)
    assert.match(src, /Modules included/)
    assert.match(src, /Derived from the permission level/)
  })

  it('shows a coverage column on the holders table', () => {
    const src = codeOf(UI)
    assert.match(src, /coverageLabel/)
    assert.match(src, /Coverage/)
  })

  it('the add flow posts to the new endpoint and reloads holders', () => {
    const src = codeOf(UI)
    assert.match(src, /'\/api\/admin\/users'/)
    assert.match(src, /person_id: addForm\.value\.person_id/)
    assert.match(src, /avs_location/)
  })
})

describe('AFC-914 stays apps-only', () => {
  it('adds no migration and no new directus_users store', () => {
    const dir = path.join(root, 'services/directus/schema/migrations')
    const names = readdirSync(dir)
    assert.equal(
      names.filter((name) => name.includes('914')).length,
      0,
      'coverage needs no new register; a 914 migration would be compliance-path',
    )
    assert.doesNotMatch(codeOf(POST), /ALTER TABLE directus_users/)
    assert.doesNotMatch(codeOf(GET), /ALTER TABLE/)
  })

  it('both user routes gate super_admin assignment behind requireSuperAdmin', () => {
    assert.match(codeOf(PATCH), /requireAccessViewer\(event\)/)
    assert.match(codeOf(POST), /requireAccessViewer\(event\)/)
    assert.match(codeOf(PATCH), /requireSuperAdmin\(event\)/)
    assert.match(codeOf(POST), /requireSuperAdmin\(event\)/)
  })
})
