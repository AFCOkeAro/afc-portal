import { z } from 'zod'
import { YOUTH_POC_ROLES } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { youthScopeFilter } from '../../../utils/youth-feed'
import { resolvePocPerson } from '../../../utils/youth-poc'

const patchSchema = z.object({
  person: z.string().uuid().optional(),
  role: z.enum(YOUTH_POC_ROLES).optional(),
  subjects: z.string().trim().max(300).nullish(),
  status: z.enum(['active', 'inactive']).optional(),
  notes: z.string().trim().max(1000).nullish(),
})

/** PATCH /api/youth/pocs/:id — update a POC; person-derived fields re-sync. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_pocs', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  await findScopedItem(event, scope, 'youth_pocs', id, {
    fields: ['id', 'branch', 'zone', 'person'],
    scope: await youthScopeFilter(event, scope, { branch: null, zone: null }),
  })
  const parsed = patchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }

  if (form.person !== undefined) {
    const person = await resolvePocPerson(event, scope, form.person)
    body.person = form.person
    body.name = person.name
    body.email = person.email
    body.phone = person.phone
    body.branch = person.branch
    body.zone = person.zone
  }
  if (form.role !== undefined) body.role = form.role
  if (form.subjects !== undefined) body.subjects = form.subjects ?? null
  if (form.status !== undefined) body.status = form.status
  if (form.notes !== undefined) body.notes = form.notes ?? null

  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'youth_pocs',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id ?? id) } }
})
