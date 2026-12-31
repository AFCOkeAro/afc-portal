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
  name: z.string().trim().min(1).max(200).optional(),
  branch_type: z
    .enum([
      'full_fledged',
      'semi_formed',
      'afwc',
      'worship_centre',
      'main',
      'satellite',
      'other',
    ])
    .optional(),
  type_label: z.enum(['FFC', 'AFWC']).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  state: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(60).nullable().optional(),
  email: z.string().trim().max(200).nullable().optional(),
  year_founded: z.number().int().min(1800).max(2100).nullable().optional(),
  prayer_room_time_1: z.string().trim().min(1).max(20).optional(),
  prayer_room_time_2: z.string().trim().min(1).max(20).optional(),
})

export type AreaLeadershipPatch = z.infer<typeof areaLeadershipPatchSchema>
export type ZoneLeadershipPatch = z.infer<typeof zoneLeadershipPatchSchema>
export type BranchLeadershipPatch = z.infer<typeof branchLeadershipPatchSchema>

/**
 * Configurable Branch / Zone / Area leadership roles (0238). Built on the
 * 0146 leadership registry so all non-primary offices share one table.
 */
export const leadershipScopeTypeSchema = z.enum(['branch', 'zone', 'area'])

export const leadershipRoleAssignmentSchema = z.object({
  scope_type: leadershipScopeTypeSchema,
  scope_id: uuidSchema,
  position_key: z.string().trim().min(1).max(60),
  /** Null clears the current holder for this office at this scope. */
  person: uuidSchema.nullable(),
  acting: z.boolean().optional(),
  /** Same office/person also applied at related scopes (e.g. branch -> zone/area). */
  extra_scopes: z
    .array(
      z.object({
        scope_type: leadershipScopeTypeSchema,
        scope_id: uuidSchema,
      }),
    )
    .max(12)
    .optional(),
})

export const leadershipPositionCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name the role').max(80),
  key: z
    .string()
    .trim()
    .max(40)
    .regex(/^[a-z0-9][a-z0-9_]*$/, 'Key uses lowercase letters, digits and underscores')
    .optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  sort_order: z.number().int().min(0).max(9999).optional(),
})

export const leadershipPositionPatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  sort_order: z.number().int().min(0).max(9999).optional(),
  is_active: z.boolean().optional(),
})

export const leadershipRoleAssistantSchema = z.object({
  scope_type: leadershipScopeTypeSchema,
  scope_id: uuidSchema,
  position_key: z.string().trim().min(1).max(60),
  /** Null clears the assistant from the current appointment. */
  person: uuidSchema.nullable(),
})

export type LeadershipRoleAssistant = z.infer<typeof leadershipRoleAssistantSchema>
export type LeadershipRoleAssignment = z.infer<typeof leadershipRoleAssignmentSchema>
export type LeadershipPositionCreate = z.infer<typeof leadershipPositionCreateSchema>
export type LeadershipPositionPatch = z.infer<typeof leadershipPositionPatchSchema>

/** Conference centre leader/contact detail edits (Dec 2026). */
export const conferenceCentrePatchSchema = z.object({
  leader: uuidSchema.nullable().optional(),
  avs_coordinator: uuidSchema.nullable().optional(),
  elementary_superintendent: uuidSchema.nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  location: z.string().trim().max(2000).nullable().optional(),
  year_started: z.number().int().min(1900).max(2100).nullable().optional(),
})
export type ConferenceCentrePatch = z.infer<typeof conferenceCentrePatchSchema>

/** Bible Study Centre leader/address edits (Dec 2026). */
export const bscPatchSchema = z.object({
  leader: uuidSchema.nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
})
export type BscPatch = z.infer<typeof bscPatchSchema>
