import { z } from 'zod'
import {
  ATTENDANCE_COST_BREAKDOWN_KEYS,
  ATTENDANCE_SPECIAL_PROGRAMS,
  attendanceCostBreakdownSchema,
} from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const ADMIN_ROLES = ['super_admin', 'area_admin', 'branch_admin', 'zone_admin']

const bodySchema = z.object({
  special_program: z.enum(ATTENDANCE_SPECIAL_PROGRAMS).optional(),
  special_note: z.string().trim().max(500).nullable().optional(),
  cost_breakdown: attendanceCostBreakdownSchema.optional(),
  total_cost: z.coerce.number().min(0).max(1_000_000_000).optional(),
})

/**
 * PATCH /api/reports/programmes/:id — admin correction of a special programme
 * (wrong programme type, title or cost breakdown/total).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sheets', 'update')
  if (!scope.roles.some((role: string) => ADMIN_ROLES.includes(role))) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only an admin can edit special programme records',
      data: { code: 'admin_required' },
    })
  }
  const id = String(getRouterParam(event, 'id') ?? '').trim()
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A programme id is required' })
  }
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const existing = await findScopedItem<{ id: string; kind: string }>(
    event,
    scope,
    'attendance_sheets',
    id,
    { fields: ['id', 'branch', 'kind', 'service_date', 'special_program'] },
  )
  if (String(existing.kind) !== 'special') {
    throw createError({
      statusCode: 422,
      statusMessage: 'Only special programme sheets can be edited here',
      data: { code: 'not_special_programme' },
    })
  }
  const payload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  }
  if (parsed.data.special_program !== undefined) {
    payload.special_program = parsed.data.special_program
  }
  if (parsed.data.special_note !== undefined) {
    payload.special_note = parsed.data.special_note
  }
  if (parsed.data.cost_breakdown !== undefined) {
    const breakdown = Object.fromEntries(
      ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [
        key,
        Number(parsed.data.cost_breakdown?.[key] ?? 0) || 0,
      ]),
    )
    payload.cost_breakdown = breakdown
    if (parsed.data.total_cost === undefined) {
      payload.total_cost = ATTENDANCE_COST_BREAKDOWN_KEYS.reduce(
        (sum, key) => sum + Number(breakdown[key] ?? 0),
        0,
      )
    }
  }
  if (parsed.data.total_cost !== undefined) {
    payload.total_cost = Math.max(0, Number(parsed.data.total_cost))
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'attendance_sheets',
    id,
    payload,
  )
  return { data: updated }
})
