import { z } from 'zod'
import { YOUTH_POC_ROLES } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
  requireCan,
  requireZoneInScope,
  resolveBranch,
  scopeZoneIds,
  throwValidation,
} from '../../../utils/portal'

const pocSchema = z.object({
  name: z.string().trim().min(1).max(160),
  role: z.enum(YOUTH_POC_ROLES).default('other'),
  person: z.string().uuid().nullish(),
  email: z.string().trim().email().max(200).nullish().or(z.literal('')),
  phone: z.string().trim().max(40).nullish(),
  subjects: z.string().trim().max(300).nullish(),
  branch: z.string().uuid().nullish(),
  zone: z.string().uuid().nullish(),
  status: z.enum(['active', 'inactive']).default('active'),
  notes: z.string().trim().max(1000).nullish(),
})

/** POST /api/youth/pocs — add a youth education point of contact. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_pocs', 'create')
  const parsed = pocSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const branch = form.branch
    ? resolveBranch(scope, form.branch)
    : scope.isArea
      ? null
      : resolveBranch(scope, null)
  let zone = form.zone ?? null
  if (branch) {
    const branchRow = await listItems<{ id: string; zone: string | null }>(
      event,
      scope,
      'branches',
      { filter: { id: { _eq: branch } }, fields: ['id', 'zone'], limit: 1 },
    )
    const branchZone = branchRow.data[0]?.zone
    if (!zone && typeof branchZone === 'string' && branchZone.length > 0) {
      zone = branchZone
    }
  }
  if (zone) {
    requireZoneInScope(scope, zone, await scopeZoneIds(event, scope))
  }

  const now = new Date().toISOString()
  const created = await createItem<Record<string, unknown>>(event, scope, 'youth_pocs', {
    name: form.name,
    role: form.role,
    person: form.person ?? null,
    email: form.email ? form.email : null,
    phone: form.phone ?? null,
    subjects: form.subjects ?? null,
    branch,
    zone,
    status: form.status,
    notes: form.notes ?? null,
    created_by: scope.session.user.id,
    created_at: now,
    updated_at: now,
  })
  return { data: { ...created, id: String(created.id) } }
})
