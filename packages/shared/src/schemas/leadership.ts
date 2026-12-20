import { z } from 'zod'
import { uuidSchema } from './common'

/**
 * Leadership pointer edits for the hierarchy and departments.
 *
 * The pointer is the existing people relation (areas.overseer, zones.leader,
 * branches.pastor, departments.leader_person). The acting flag marks a
 * temporary holder without changing the permission/grant attached to office.
 */
export const areaLeadershipPatchSchema = z.object({
  overseer: uuidSchema.nullable().optional(),
  overseer_acting: z.boolean().optional(),
})

export const zoneLeadershipPatchSchema = z.object({
  leader: uuidSchema.nullable().optional(),
  leader_acting: z.boolean().optional(),
})

export const branchLeadershipPatchSchema = z.object({
  pastor: uuidSchema.nullable().optional(),
  pastor_acting: z.boolean().optional(),
})

export type AreaLeadershipPatch = z.infer<typeof areaLeadershipPatchSchema>
export type ZoneLeadershipPatch = z.infer<typeof zoneLeadershipPatchSchema>
export type BranchLeadershipPatch = z.infer<typeof branchLeadershipPatchSchema>
