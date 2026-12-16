import { z } from 'zod'
import { YOUTH_POC_ROLES } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  requireCan,
  throwValidation,
} from '../../../utils/portal'
import { resolvePocPerson } from '../../../utils/youth-poc'

const pocSchema = z.object({
  person: z.string().uuid('Choose a person from the church database'),
  role: z.enum(YOUTH_POC_ROLES).default('other'),
  subjects: z.string().trim().max(300).nullish(),
  status: z.enum(['active', 'inactive']).default('active'),
  notes: z.string().trim().max(1000).nullish(),
})

/** POST /api/youth/pocs — add a youth education POC from the church database. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_pocs', 'create')
  const parsed = pocSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const person = await resolvePocPerson(event, scope, form.person)

  const now = new Date().toISOString()
  const created = await createItem<Record<string, unknown>>(event, scope, 'youth_pocs', {
    name: person.name,
    role: form.role,
    person: form.person,
    email: person.email,
    phone: person.phone,
    subjects: form.subjects ?? null,
    branch: person.branch,
    zone: person.zone,
    status: form.status,
    notes: form.notes ?? null,
    created_by: scope.session.user.id,
    created_at: now,
    updated_at: now,
  })
  return { data: { ...created, id: String(created.id) } }
})
