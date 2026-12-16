/**
 * Households.
 *
 * A household is the family unit behind `people.household` (data-model §2.5,
 * expanded in data-model-expansion §4.1 with `household_head`, `zone`,
 * `wedding_date`, `status` and the geo pin). The staff form covers the fields a
 * branch admin can type in one sitting; `zone` is Flow-maintained from
 * `branch` and `status` defaults to `active` server-side, so neither is a form
 * field. The geo/map-pin capture is deferred (address text only).
 *
 * `name` is required on the form even though the column is nullable: existing
 * rows predate the form, but a staff member creating a household without a
 * name produces an unfindable row in the list.
 */
import { z } from 'zod'
import { dateSchema, optionalNote, optionalText, phoneSchema, uuidSchema } from './common'
import { householdRoleSchema } from './household-wizard'

export const householdFormSchema = z.object({
  name: z.string().trim().min(1, 'Name the household').max(255),
  branch: optionalText(36),
  address: optionalNote(),
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || phoneSchema.safeParse(value).success, {
      message: 'Enter a valid phone number with country code',
    })
    .optional(),
  wedding_date: z.preprocess(
    (value) => (value === '' ? undefined : value),
    dateSchema.optional(),
  ),
  household_head: z.preprocess(
    (value) => (value === '' ? undefined : value),
    uuidSchema.optional(),
  ),
  /** Single-parent household tag (board Dec 2026). */
  single_parent: z.boolean().optional(),
})

export type HouseholdForm = z.infer<typeof householdFormSchema>
export type HouseholdFormInput = z.input<typeof householdFormSchema>

/** PATCH accepts any subset of the form; empty objects are rejected. */
export const householdPatchSchema = householdFormSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' })
export type HouseholdPatch = z.infer<typeof householdPatchSchema>

/**
 * Link a person into a household (`people.household` M2O, data-model §2.3).
 * The household id comes from the route; the body names exactly one person
 * plus, optionally, their place in the family. A chosen role is stamped on
 * `people.household_role` in the same write; `head_of_household` also names
 * the row on `households.household_head`, mirroring the wizard and the
 * Make-head action. Omit it to keep the person's current role untouched.
 * Unlink uses the same shape and clears the field server-side.
 */
export const householdMemberLinkSchema = z.object({
  person: uuidSchema,
  role: householdRoleSchema.optional(),
})
export type HouseholdMemberLink = z.infer<typeof householdMemberLinkSchema>

/** Narrow a {@link HouseholdForm} to the keys that are actually writable. */
export function toHouseholdPayload(form: HouseholdForm): Record<string, unknown> {
  return {
    name: form.name,
    branch: form.branch ?? null,
    address: form.address ?? null,
    phone: form.phone ?? null,
    wedding_date: form.wedding_date ?? null,
    household_head: form.household_head ?? null,
    single_parent: form.single_parent === true,
    status: 'active',
  }
}
