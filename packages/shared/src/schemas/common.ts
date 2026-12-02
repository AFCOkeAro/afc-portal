/**
 * Primitives shared by every form schema.
 *
 * A schema per form rather than one schema per collection: a form sends what
 * the person typed, which is not the row. `people` has eleven columns on the
 * page and forty in Directus; validating the row would make every form fail on
 * fields it never shows.
 */
import { z } from 'zod'

export const uuidSchema = z.string().uuid()

/** `YYYY-MM-DD`, the wire format for a Postgres `date`. */
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date')

/** Optional wall-clock time; blank means the time is not set. */
export const optionalTime = () =>
  z
    .union([timeSchema, z.literal('')])
    .optional()
    .transform((value) => (value === '' ? undefined : value))

/** ISO 8601 with an offset, the wire format for a `timestamptz`. */
export const dateTimeSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Expected an ISO 8601 timestamp')

/**
 * `HH:MM` 24-hour, the wire format for a Postgres `time` written from a
 * `<input type="time">`. Zero-padded, so lexicographic order is time order
 * and an end-after-start refine can compare strings directly.
 */
export const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected a 24-hour HH:MM time')

/** Postgres `numeric(12,2)` arrives as a string; it is not a float. */
export const moneySchema = z
  .union([
    z
      .string()
      .regex(/^\d+(\.\d{1,2})?$/, 'Expected a decimal amount with at most two places'),
    z.literal(''),
    z.null(),
  ])
  .transform((value) => (value === '' || value === null ? null : value))

/**
 * A trimmed string that is optional, and normalises `""` to `undefined`.
 * Forms submit empty inputs; Directus stores NULL. Without this, every optional
 * field would round-trip as an empty string instead of null.
 */
export const optionalText = (max = 255) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value === '' ? undefined : value))

/** As `optionalText`, but the column is a `text` and has no length cap. */
export const optionalNote = () => optionalText(4000)

/**
 * Canonical digits for a phone number: punctuation is stripped, a leading
 * `00` international prefix becomes a bare country code, and a Nigerian
 * 11-digit leading-0 number becomes 234-prefixed. The result carries no `+`
 * so comparisons and WhatsApp's digits-only recipient are stable.
 */
export function canonicalPhoneDigits(value: string | null | undefined): string {
  let digits = String(value ?? '').replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = `234${digits.slice(1)}`
  }
  return digits
}

/** E.164-shaped string for storage/display, or null when 7–15 digits were not supplied. */
export function normalizePhoneE164(value: string | null | undefined): string | null {
  const digits = canonicalPhoneDigits(value)
  return digits.length >= 7 && digits.length <= 15 ? `+${digits}` : null
}

/**
 * Phone numbers with an explicit country code, or a Nigerian national number.
 * The form sends country code + local number, and this accepts both that
 * shape and old local-only rows. The output is normalised to a leading `+`
 * so one subscriber number has one stored shape.
 */
export const phoneSchema = z
  .string()
  .trim()
  .transform((value) => {
    const cleaned = value.replace(/[\s\-().]/g, '')
    return cleaned.startsWith('00') ? `+${cleaned.slice(2)}` : cleaned
  })
  .refine((value) => /^(\+?[1-9]\d{6,14}|0[789][01]\d{8})$/.test(value), {
    message: 'Expected a phone number with country code, for example +2348012345678',
  })
  .transform((value) => normalizePhoneE164(value) ?? value)

export const emailSchema = z.string().trim().email()

/**
 * Free-text search passed straight through to a Directus `search` query.
 * Bounded here so a URL cannot carry an unbounded query string into a filter.
 */
export const searchSchema = z.string().trim().max(120).optional()

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(25),
  search: searchSchema,
  sort: z.string().trim().max(80).optional(),
})
export type ListQuery = z.infer<typeof listQuerySchema>

/** The Directus list envelope. `meta.total` is what the UI paginates on. */
export interface ListResponse<T> {
  data: T[]
  meta: {
    total: number
    page: number
    limit: number
  }
}

/**
 * Standard error body for every server route in this app, so a client can
 * branch on `error.code` instead of parsing prose.
 */
export interface ApiError {
  error: {
    code: string
    message: string
    /** Field-level detail, keyed by field path. Safe to show next to an input. */
    fields?: Record<string, string>
  }
}
