import { z } from 'zod'
import { YOUTH_POC_ROLES } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  requireZoneInScope,
  resolveBranch,
  scopeZoneIds,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { youthScopeFilter } from '../../../utils/youth-feed'

const patchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  role: z.enum(YOUTH_POC_ROLES).optional(),
  person: z.string().uuid().nullish(),
  email: z.string().trim().email().max(200).nullish().or(z.literal('')),
  phone: z.string().trim().max(40).nullish(),
  subjects: z.string().trim().max(300).nullish(),
  branch: z.string().uuid().nullish(),
  zone: z.string().uuid().nullish(),
  status: z.enum(['active', 'inactive']).optional(),
  notes: z.string().trim().max(1000).nullish(),
})

/** PATCH /api/youth/pocs/:id — update a POC within scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_pocs', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  await findScopedItem(event, scope, 'youth_pocs', id, {
    fields: ['id', 'branch', 'zone'],
    scope: await youthScopeFilter(event, scope, { branch: null, zone: null }),
  })
  const parsed = patchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }

  if (form.name !== undefined) body.name = form.name
  if (form.role !== undefined) body.role = form.role
  if (form.person !== undefined) body.person = form.person ?? null
  if (form.email !== undefined) body.email = form.email ? form.email : null
  if (form.phone !== undefined) body.phone = form.phone ?? null
  if (form.subjects !== undefined) body.subjects = form.subjects ?? null
  if (form.status !== undefined) body.status = form.status
  if (form.notes !== undefined) body.notes = form.notes ?? null

  let branch: string | null | undefined
  if (form.branch !== undefined) {
    branch = form.branch ? resolveBranch(scope, form.branch) : null
    body.branch = branch
  }
  if (form.zone !== undefined) {
    if (form.zone) {
      requireZoneInScope(scope, form.zone, await scopeZoneIds(event, scope))
    }
    body.zone = form.zone ?? null
  } else if (branch) {
    const branchRow = await listItems<{ id: string; zone: string | null }>(
      event,
      scope,
      'branches',
      { filter: { id: { _eq: branch } }, fields: ['id', 'zone'], limit: 1 },
    )
    const branchZone = branchRow.data[0]?.zone
    if (typeof branchZone === 'string' && branchZone.length > 0) {
      body.zone = branchZone
    }
  }

  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'youth_pocs',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id ?? id) } }
})
