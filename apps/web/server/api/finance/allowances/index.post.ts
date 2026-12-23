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
  const scope = await getPortalScope(event)
  requireCan(scope, 'finance_allowances', 'create')
  const parsed = financeAllowanceFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  let serialNo = form.serial_no ?? null
  if (serialNo === null) {
    const existing = await listItems<{ serial_no?: number | null }>(
      event,
      scope,
      'finance_allowances',
      {
        filter: { district: { _eq: form.district } },
        fields: ['id', 'serial_no'],
        sort: '-serial_no',
        limit: 50,
      },
    )
    const max = existing.data.reduce(
      (value, row) => Math.max(value, Number(row.serial_no ?? 0)),
      0,
    )
    serialNo = max + 1
  }
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_allowances',
    {
      region: form.region,
      district: form.district,
      serial_no: serialNo,
      name: form.name,
      designation: form.designation,
      zone_branch: form.zone_branch ?? null,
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
