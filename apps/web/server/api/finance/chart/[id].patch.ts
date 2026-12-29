import { financeAccountPatchSchema } from '@afc/shared'
import {
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/** PATCH /api/finance/chart/:id — edit an account line (area/super admin). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_account_codes', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An account id is required' })
  const existing = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_accounts',
    { filter: { id: { _eq: id } }, fields: ['id'], limit: 1 },
  )
  if (!existing.data[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That finance account was not found',
    })
  }
  const parsed = financeAccountPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value !== undefined) body[key] = value
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'finance_accounts',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id) } }
})
