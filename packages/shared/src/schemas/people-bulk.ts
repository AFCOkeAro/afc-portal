/**
 * Bulk people actions (people-list multi-select).
 *
 * Row selection drives three staff actions: create a household from the
 * selected, add/remove free tags, and archive. Tags are deliberately free
 * text on the person row (no fixed vocabulary like event registrations):
 * normalisation here is the single authority so the bulk route, the person
 * page editor and every future writer store the same shape.
 */
import { z } from 'zod'
import { uuidSchema } from './common'
import { ageInYears } from './person'
import { householdRoleSchema } from './household-wizard'

/** At most 50 people per bulk submit: a bulk bar is triage, not an importer. */
export const BULK_IDS_MAX = 50
/** At most 20 tags per person; longer values are dropped, not truncated. */
export const BULK_TAG_MAX = 20
export const BULK_TAG_LEN = 40

/**
 * Free-tag normalisation: lowercase, trimmed, empties dropped, deduped,
 * capped. Accepts an array or a comma-separated string (the person page
 * editor sends one string; the bulk route sends an array).
 */
export function normalizePersonTags(input: unknown): string[] {
  const list = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(',')
      : []
  const seen = new Set<string>()
  for (const raw of list) {
    const tag = String(raw ?? '')
      .trim()
      .toLowerCase()
    if (!tag || tag.length > BULK_TAG_LEN) continue
    if (!seen.has(tag)) {
      seen.add(tag)
      if (seen.size >= BULK_TAG_MAX) break
    }
  }
  return [...seen]
}

/**
 * Non-head default household role by age: under 18 → child, otherwise
 * relative. Spouse is never inferred — the office assigns it on review.
 */
export function defaultHouseholdRole(
  dateOfBirth: string | null | undefined,
  today: Date = new Date(),
): 'child' | 'relative' {
  const age = ageInYears(dateOfBirth, today)
  if (age !== null && age < 18) return 'child'
  return 'relative'
}

const personIds = z.array(uuidSchema).min(1).max(BULK_IDS_MAX)

export const peopleBulkSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create-household'),
    person_ids: personIds,
    head_id: uuidSchema,
    household_name: z.string().trim().max(255).optional(),
    /** Explicit per-person roles. Omitted people fall back to the age rule;
     * the head is always stamped head_of_household whatever is sent. */
    roles: z.record(uuidSchema, householdRoleSchema).optional(),
  }),
  z.object({
    action: z.literal('add-tags'),
    person_ids: personIds,
    tags: z.array(z.string()).min(1).max(BULK_TAG_MAX),
  }),
  z.object({
    action: z.literal('remove-tags'),
    person_ids: personIds,
    tags: z.array(z.string()).min(1).max(BULK_TAG_MAX),
  }),
  z.object({
    action: z.literal('archive'),
    person_ids: personIds,
  }),
])

export type PeopleBulk = z.infer<typeof peopleBulkSchema>
export type PeopleBulkInput = z.input<typeof peopleBulkSchema>
