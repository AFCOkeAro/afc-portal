import { z } from 'zod'

const targetMetric = z.coerce
  .number()
  .int()
  .min(0, 'Targets cannot be negative')
  .max(100000000)

export const growthTargetSchema = z.object({
  branch: z.string().uuid('Choose a branch'),
  year: z.coerce.number().int().min(2000).max(2100),
  attendance_target: targetMetric.default(0),
  newcomers_target: targetMetric.default(0),
  blessings_target: targetMetric.default(0),
  special_program_attendance_target: targetMetric.default(0),
})

export type GrowthTargetInput = z.infer<typeof growthTargetSchema>
