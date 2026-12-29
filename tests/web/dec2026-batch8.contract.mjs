/**
 * AFC-1476 Dec 2026 batch 8 contract:
 * - canonical age bands (child/teen/youth 18-35/adult 36+) across the portal;
 *   public registration derives/validates age_group from DOB and the data
 *   repair migration fixes stale youth/adult rows
 * - WhatsApp ticket auto-send: opt-in persisted for the linked person, marker
 *   stamped on accepted sends, historical sends backfilled
 * - Retired added to person lifecycle status across DB, API and UI
 * - admins can add/edit/remove worker offices and appointment years
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { ageGroupFromAge, ageGroupFromDob, effectiveAgeGroup } =
  await import('../../packages/shared/src/accommodation.ts')
const { registrationFormSchema } =
  await import('../../packages/shared/src/schemas/registration.ts')
const { normalizeWorkerRoleLabels } =
  await import('../../packages/shared/src/worker-roles.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

const baseRegistration = {
  event: 'event-1',
  registrant_first_name: 'Ada',
  registrant_last_name: 'Okafor',
  gender: 'female',
  email: 'ada@example.com',
  phone: '+2348031234567',
  branch: 'OKE-ARO',
  guardian_name: '',
  guardian_phone: '',
  guardian_email: '',
  guardian_consent: false,
  consent_whatsapp: false,
  medical_notes: '',
  allergies: '',
  emergency_contact_name: '',
  emergency_contact_phone: '',
}

describe('canonical age bands across the portal', () => {
  it('uses child <13, teen 13-17, youth 18-35, adult 36+', () => {
    assert.equal(ageGroupFromAge(12), 'child')
    assert.equal(ageGroupFromAge(13), 'teen')
    assert.equal(ageGroupFromAge(17), 'teen')
    assert.equal(ageGroupFromAge(18), 'youth')
    assert.equal(ageGroupFromAge(35), 'youth')
    assert.equal(ageGroupFromAge(36), 'adult')
    assert.equal(ageGroupFromAge(null), 'unknown')
    const at = '2026-12-20T00:00:00Z'
    assert.equal(ageGroupFromDob('1990-07-26', at), 'adult')
    assert.equal(ageGroupFromDob('1999-08-11', at), 'youth')
    assert.equal(effectiveAgeGroup('1990-07-26', 'youth', at), 'adult')
    assert.equal(effectiveAgeGroup('1999-08-11', 'adult', at), 'youth')
  })

  it('rejects a claimed youth/adult band that disagrees with the DOB', () => {
    const wrongYouth = registrationFormSchema.safeParse({
      ...baseRegistration,
      date_of_birth: '1990-07-26',
      age_group: 'youth',
    })
    assert.equal(wrongYouth.success, false)
    assert.ok(
      wrongYouth.error.issues.some(
        (issue) =>
          issue.path.join('.') === 'age_group' &&
          /does not match the date of birth/.test(issue.message),
      ),
    )
    const wrongAdult = registrationFormSchema.safeParse({
      ...baseRegistration,
      date_of_birth: '1999-08-11',
      age_group: 'adult',
    })
    assert.equal(wrongAdult.success, false)
    const rightYouth = registrationFormSchema.safeParse({
      ...baseRegistration,
      date_of_birth: '1999-08-11',
      age_group: 'youth',
    })
    assert.equal(rightYouth.success, true)
    assert.equal(rightYouth.data.age_group, 'youth')
    const unknownWithDob = registrationFormSchema.safeParse({
      ...baseRegistration,
      date_of_birth: '1999-08-11',
      age_group: 'unknown',
    })
    assert.equal(unknownWithDob.success, true)
    assert.equal(unknownWithDob.data.age_group, 'youth')
  })

  it('derives minor consent from DOB when an unknown band is supplied', () => {
    const minor = registrationFormSchema.safeParse({
      ...baseRegistration,
      date_of_birth: '2014-06-01',
      age_group: 'unknown',
    })
    assert.equal(minor.success, false)
    assert.ok(
      minor.error.issues.some((issue) => issue.path.join('.') === 'guardian_consent'),
    )
    const consented = registrationFormSchema.safeParse({
      ...baseRegistration,
      date_of_birth: '2014-06-01',
      age_group: 'unknown',
      guardian_name: 'Parent Okafor',
      guardian_phone: '+2348031234568',
      guardian_consent: true,
    })
    assert.equal(consented.success, true)
    assert.equal(consented.data.age_group, 'child')
  })

  it('routes every form and server path through the shared DOB/age helper', () => {
    const membership = read('apps/web/server/api/public/membership.post.ts')
    assert.match(membership, /ageGroupFromAge\(age\)/)
    assert.doesNotMatch(membership, /function ageGroupForAge/)
    const memberRegister = read('apps/web/server/api/member/events/[id]/register.post.ts')
    assert.match(memberRegister, /ageGroupFromAge/)
    assert.match(memberRegister, /ageInYearsFromDob/)
    for (const rel of [
      'apps/web/pages/register.vue',
      'apps/web/components/RegistrationCreateModal.vue',
      'apps/web/components/RegistrationGroupModal.vue',
    ]) {
      const src = read(rel)
      assert.match(src, /ageGroupFromDob/, rel)
      assert.match(src, /age_group/, rel)
    }
    const publicForm = read('apps/web/pages/register.vue')
    assert.match(publicForm, /:disabled="derivedAgeGroup !== null"/)
  })

  it('ships migration 0233 repairing age groups and WhatsApp markers', () => {
    const file =
      'services/directus/schema/migrations/20261220_0233_age_group_whatsapp_backfill.sql'
    assert.ok(existsSync(path.join(root, file)))
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261220_0233_age_group_whatsapp_backfill.down.sql',
        ),
      ),
    )
    const sql = read(file)
    assert.match(sql, /UPDATE event_registrations/)
    assert.match(sql, /age_group = fixed\.age_group/)
    assert.match(sql, /<= 35 THEN 'youth'/)
    assert.match(sql, /ticket_whatsapp_sent_at = sent\.sent_at/)
    assert.match(sql, /communication_recipients/)
  })
})

describe('WhatsApp ticket auto-send source fixes', () => {
  it('stamps ticket_whatsapp_sent_at on accepted automatic sends', () => {
    const hook = read('apps/web/server/utils/registration-confirmation.ts')
    assert.match(hook, /serverToken\?: string/)
    assert.match(hook, /ticket_whatsapp_sent_at: new Date\(\)\.toISOString\(\)/)
    assert.match(hook, /if \(input\.serverToken\)/)
    const route = read('apps/web/server/api/register.post.ts')
    assert.match(route, /serverToken: whatsappEnv \? serverToken : undefined/)
    const speaker = read('apps/web/server/api/public/speaker-registration.post.ts')
    assert.match(speaker, /serverToken: whatsappEnv \? serverToken : undefined/)
  })

  it('persists a ticked opt-in against the linked person on every register path', () => {
    const route = read('apps/web/server/api/register.post.ts')
    assert.match(route, /writePersonWhatsappConsent/)
    assert.match(route, /if \(identityPid && form\.consent_whatsapp === true\)/)
    assert.match(route, /granted: true/)
    assert.match(route, /basis: minor \? 'guardian' : 'explicit_opt_in'/)
    assert.match(route, /peopleConsentFailed/)
    assert.match(route, /writeContactWhatsappConsent/)
  })

  it('backfills the sent marker only for accepted ticket templates', () => {
    const sql = read(
      'services/directus/schema/migrations/20261220_0233_age_group_whatsapp_backfill.sql',
    )
    assert.match(sql, /r\.status IN \('sent', 'delivered', 'read'\)/)
    assert.match(sql, /ticket_confirmation_wa_v6/)
    assert.match(sql, /er\.ticket_whatsapp_sent_at IS NULL/)
  })
})

describe('Retired person lifecycle status', () => {
  it('widens both DB constraints and updates the rollback safely', () => {
    const file =
      'services/directus/schema/migrations/20261220_0234_person_status_retired.sql'
    assert.ok(existsSync(path.join(root, file)))
    const sql = read(file)
    assert.match(sql, /people_status_check/)
    assert.match(sql, /people_status_lifecycle_check/)
    assert.match(sql, /'retired'/)
    const down = read(
      'services/directus/schema/migrations/rollback/20261220_0234_person_status_retired.down.sql',
    )
    assert.match(down, /SET status = 'archived' WHERE status = 'retired'/)
    assert.ok(existsSync(path.join(root, 'tests/db/178_person_status_retired.sql')))
  })

  it('exposes Retired in shared types, API and both UI dropdowns', () => {
    assert.match(read('packages/shared/src/types.ts'), /\| 'retired'/)
    assert.match(
      read('apps/web/server/utils/automation-rules.ts'),
      /AUTOMATION_PERSON_STATUSES[\s\S]*?'retired'/,
    )
    assert.match(
      read('apps/web/server/api/people/[id].patch.ts'),
      /PERSON_STATUS_VALUES[\s\S]*?'retired'/,
    )
    assert.match(
      read('apps/web/pages/people/index.vue'),
      /label: 'Retired', value: 'retired'/,
    )
    assert.match(
      read('apps/web/pages/people/[id].vue'),
      /label: 'Retired', value: 'retired'/,
    )
    assert.match(read('apps/web/components/AutomationRulesPanel.vue'), /'retired'/)
  })
})

describe('admin worker office editing', () => {
  it('normalises standard offices and appointment years in shared helper', () => {
    assert.deepEqual(
      normalizeWorkerRoleLabels([
        'teacher (2019)',
        'Usher',
        'AVS (2021)',
        'Teacher (2019)',
      ]),
      ['Teacher (2019)', 'Usher', 'AVS (2021)'],
    )
    assert.deepEqual(normalizeWorkerRoleLabels(['Altar Worker']), ['Altar Worker'])
    assert.equal(normalizeWorkerRoleLabels(['Teacher (1800)']), null)
    assert.equal(normalizeWorkerRoleLabels('Teacher'), null)
    const shared = read('packages/shared/src/worker-roles.ts')
    for (const role of ['Teacher', 'Usher', 'AVS', 'Pastor', 'Minister', 'Chorister']) {
      assert.match(shared, new RegExp(`'${role}'`))
    }
  })

  it('accepts an admin-only worker_roles patch with validation', () => {
    const route = read('apps/web/server/api/people/[id].patch.ts')
    assert.match(route, /normalizeWorkerRoleLabels/)
    assert.match(route, /body, 'worker_roles'/)
    assert.match(route, /toPostgresTextArray\(normalized\)/)
    assert.match(route, /worker_roles: normalized/)
    assert.match(route, /requireCan\(scope, 'people', 'update'\)/)
  })

  it('person profile lets admins add, edit the year, and remove offices', () => {
    const page = read('apps/web/pages/people/[id].vue')
    assert.match(page, /STANDARD_WORKER_ROLES/)
    assert.match(page, /label="Add office"/)
    assert.match(page, /label="Worker office"/)
    assert.match(page, /label="Year appointed"/)
    assert.match(page, /async function saveWorkerRole/)
    assert.match(page, /async function removeWorkerRole/)
    assert.match(
      page,
      /api\.patch\(`\/api\/people\/\$\{person\.value\.id\}`, \{ worker_roles: roles \}\)/,
    )
    assert.match(page, /:aria-label="`Edit \$\{office\.role\}`"/)
    assert.match(page, /:aria-label="`Remove \$\{office\.role\}`"/)
  })
})
