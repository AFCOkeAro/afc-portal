import { z } from 'zod'
import { uuidSchema } from './common'
import {
  CALENDAR_REMINDER_CATEGORIES,
  CALENDAR_REMINDER_RECURRENCES,
} from '../calendar-reminders'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
const nullableDate = isoDate.nullable().optional()
const nullableUuid = uuidSchema.nullable().optional()

export const calendarReminderFieldsSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160),
  notes: z.string().trim().max(1000).nullable().optional(),
  category: z.enum(CALENDAR_REMINDER_CATEGORIES).default('other'),
  branch: nullableUuid,
  zone: nullableUuid,
  area: nullableUuid,
  start_date: isoDate,
  end_date: nullableDate,
  recurrence: z.enum(CALENDAR_REMINDER_RECURRENCES).default('none'),
  interval_count: z.coerce.number().int().min(1).max(52).optional(),
  weekday: z.coerce.number().int().min(0).max(6).nullable().optional(),
  day_of_month: z.coerce.number().int().min(1).max(31).nullable().optional(),
  nth: z.coerce
    .number()
    .int()
    .refine((value) => value === -1 || (value >= 1 && value <= 5), {
      message: 'Use -1 (last) or 1-5',
    })
    .nullable()
    .optional(),
  month: z.coerce.number().int().min(1).max(12).nullable().optional(),
  start_time: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)')
    .nullable()
    .optional(),
  location: z.string().trim().max(200).nullable().optional(),
  is_active: z.boolean().optional(),
  paused_from: nullableDate,
  paused_until: nullableDate,
})

export const calendarReminderCreateSchema = calendarReminderFieldsSchema
export const calendarReminderPatchSchema = calendarReminderFieldsSchema.partial()
export type CalendarReminderCreate = z.infer<typeof calendarReminderCreateSchema>
export type CalendarReminderPatch = z.infer<typeof calendarReminderPatchSchema>

export const calendarReminderExceptionSchema = z.object({
  occurrence_date: isoDate,
  action: z.enum(['moved', 'cancelled']),
  moved_to: nullableDate,
  moved_time: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)')
    .nullable()
    .optional(),
  note: z.string().trim().max(300).nullable().optional(),
})
export type CalendarReminderExceptionInput = z.infer<
  typeof calendarReminderExceptionSchema
>
