import { financeAccountFormSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  requireCan,
  throwValidation,
} from '../../utils/portal'

/** POST /api/finance/chart — add a finance account line (area/super admin). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_account_codes', 'create')
  const parsed = financeAccountFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_accounts',
    {
      sage_code: form.sage_code ?? null,
      qb_code: form.qb_code ?? null,
      name: form.name,
      section: form.section,
      scope_level: form.scope_level,
      sort_order: form.sort_order,
      active: form.active,
    },
  )
  return { data: { ...created, id: String(created.id) } }
})
