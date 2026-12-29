import { z } from 'zod'
import { uuidSchema } from './common'

/** Week starts Monday for school/outreach visitation reports. */
export function outreachWeekStartKey(value: string | Date): string {
  const date =
    value instanceof Date ? new Date(value.getTime()) : new Date(`${value}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return ''
  const day = date.getUTCDay()
  const offset = (day + 6) % 7
  date.setUTCDate(date.getUTCDate() - offset)
  return date.toISOString().slice(0, 10)
}

export const outreachWeeklyReportSchema = z
  .object({
    location: uuidSchema,
    secretary_person: uuidSchema.nullable().optional(),
    secretary_name: z.string().trim().max(200).nullable().optional(),
    week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Week start must be YYYY-MM-DD'),
    visited: z.boolean().default(true),
    nothing_to_report: z.boolean().default(false),
    challenges: z.string().trim().max(4000).nullable().optional(),
    victories: z.string().trim().max(4000).nullable().optional(),
    notes: z.string().trim().max(4000).nullable().optional(),
  })
  .refine(
    (row) =>
      row.nothing_to_report ||
      !row.visited ||
      Boolean(
        (row.challenges && row.challenges.trim().length > 0) ||
        (row.victories && row.victories.trim().length > 0) ||
        (row.notes && row.notes.trim().length > 0),
      ),
    {
      message: 'Add a challenge or victory, or tick “Visited — nothing to report”.',
      path: ['challenges'],
    },
  )

export type OutreachWeeklyReportInput = z.infer<typeof outreachWeeklyReportSchema>

export const outreachWeeklyReportPatchSchema = z.object({
  visited: z.boolean().optional(),
  nothing_to_report: z.boolean().optional(),
  challenges: z.string().trim().max(4000).nullable().optional(),
  victories: z.string().trim().max(4000).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
})
