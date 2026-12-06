/**
 * Household form blank-tolerance — pure contract.
 *
 * The Add/Edit household modal submits '' for untouched optional fields.
 * dateSchema/uuidSchema reject '' before any trailing .transform runs, so
 * a blank (optional) wedding date and the unrendered head picker failed
 * every modal submit — the head failure with no visible field error at
 * all. Blank optional fields must parse to undefined instead.
 *
 * Run: node --test tests/web/household-form.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { householdFormSchema } =
  await import('../../packages/shared/src/schemas/household.ts')
const { householdWizardSchema } =
  await import('../../packages/shared/src/schemas/household-wizard.ts')

describe('householdFormSchema blank tolerance', () => {
  it('accepts the untouched modal shape (blank optionals)', () => {
    const parsed = householdFormSchema.safeParse({
      name: 'Adeyemi family',
      branch: '123e4567-e89b-42d3-a456-426614174000',
      address: '',
      phone: '',
      wedding_date: '',
      household_head: '',
    })
    assert.equal(parsed.success, true)
    if (parsed.success) {
      assert.equal(parsed.data.wedding_date, undefined)
      assert.equal(parsed.data.household_head, undefined)
    }
  })

  it('still requires the household name', () => {
    const parsed = householdFormSchema.safeParse({
      name: '',
      branch: undefined,
      address: '',
      phone: '',
      wedding_date: '',
      household_head: '',
    })
    assert.equal(parsed.success, false)
  })

  it('still rejects a bad wedding date', () => {
    const parsed = householdFormSchema.safeParse({
      name: 'Adeyemi family',
      wedding_date: 'not-a-date',
    })
    assert.equal(parsed.success, false)
  })
})

describe('householdWizardSchema blank tolerance', () => {
  const member = {
    role: 'head_of_household',
    first_name: 'Test',
    last_name: 'Family',
    gender: 'male',
    consent_sms: false,
    consent_whatsapp: false,
  }

  it('accepts blank optional dates as undefined', () => {
    const parsed = householdWizardSchema.safeParse({
      members: [{ ...member, date_of_birth: '', phone: '', email: '' }],
      wedding_date: '',
    })
    assert.equal(parsed.success, true)
  })
})
