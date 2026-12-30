import { z } from 'zod'
import {
  getPortalScope,
  listItems,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import { requireArea } from '../../utils/admin-guard'

/**
 * PATCH /api/expense-categories/:key — edit a spend category (Dec 2026):
 * label, sort order and active/retired state. Keys are immutable because
 * expenses and budgets reference them. Area-only, matching the create
 * route; deactivating hides the category from new records while existing
 * rows keep their history.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireArea(event)

  const key = String(getRouterParam(event, 'key') ?? '').trim()
  if (!key) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A category key is required',
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = z
    .object({
      label: z.string().trim().min(1).max(80).optional(),
      sort: z.number().int().min(0).max(100000).optional(),
      active: z.boolean().optional(),
    })
    .refine(
      (value) =>
        value.label !== undefined ||
        value.sort !== undefined ||
        value.active !== undefined,
      { message: 'Provide label, sort or active to update' },
    )
    .safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const existing = await listItems<{ key: string }>(event, scope, 'expense_categories', {
    filter: { key: { _eq: key } },
    fields: ['key'],
    limit: 1,
  })
  if (!existing.data[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That category is not on record',
      data: { code: 'not_found' },
    })
  }

  const patch: Record<string, unknown> = {}
  if (form.label !== undefined) patch.label = form.label
  if (form.sort !== undefined) patch.sort = form.sort
  if (form.active !== undefined) patch.active = form.active

  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'expense_categories',
    key,
    patch,
  )
  return { data: { ...updated, key: String(updated.key ?? key) } }
})
