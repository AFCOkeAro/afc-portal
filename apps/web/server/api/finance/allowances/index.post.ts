import { financeAllowanceFormSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
} from '../../../utils/portal'

/** POST /api/finance/allowances — add a staff allowance schedule row. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_allowances', 'create')
  const parsed = financeAllowanceFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  let branchName = form.zone_branch ?? null
  if (form.branch) {
    const branchRes = await listItems<{ id: string; name: string }>(
      event,
      scope,
      'branches',
      { filter: { id: { _eq: form.branch } }, fields: ['id', 'name'], limit: 1 },
    ).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
    if (branchRes.data[0]?.name) branchName = branchRes.data[0].name
  }
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_allowances',
    {
      region: form.region,
      area: form.area,
      person: form.person ?? null,
      branch: form.branch ?? null,
      name: form.name,
      designation: form.designation,
      zone_branch: branchName,
      basic_stipend: form.basic_stipend,
      data_allowance: form.data_allowance,
      housekeep_allowance: form.housekeep_allowance,
      vehicle_allowance: form.vehicle_allowance,
      driver_allowance: form.driver_allowance,
      fuel_allowance: form.fuel_allowance,
      newspaper_allowance: form.newspaper_allowance,
      others_allowance: form.others_allowance,
      active: form.active,
      notes: form.notes ?? null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  )
  return { data: { ...created, id: String(created.id) } }
})
