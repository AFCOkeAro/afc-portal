import { z } from 'zod'
import { UNDERGRADUATE_CONTACT_MODES } from '@afc/shared'
import { campusStudentScopeFilter, CAMPUS_STUDENT_FIELDS } from '../../../../utils/campus'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'

const contactSchema = z
  .object({
    contact_date: z.string().date().optional(),
    contact_mode: z.enum(UNDERGRADUATE_CONTACT_MODES).default('call'),
    summary_note: z.string().trim().min(1, 'Add a summary note').max(4000),
    other_mode_detail: z.string().trim().max(4000).nullish(),
    fellowship_attending: z.boolean().default(false),
    church_attending: z.boolean().default(false),
    spirituality_notes: z.string().trim().max(4000).nullish(),
    welfare_food: z.boolean().default(false),
    welfare_health: z.boolean().default(false),
    welfare_finance: z.boolean().default(false),
    welfare_notes: z.string().trim().max(4000).nullish(),
    current_gp: z.number().min(0).nullish(),
    cgpa: z.number().min(0).nullish(),
    academics_notes: z.string().trim().max(4000).nullish(),
  })
  .refine(
    (form) =>
      form.contact_mode !== 'other' ||
      (typeof form.other_mode_detail === 'string' &&
        form.other_mode_detail.trim().length > 0),
    {
      message: "Describe what the 'Other' mode entails",
      path: ['other_mode_detail'],
    },
  )

/** POST /api/campus/students/:id/contacts — log a YDD call/chat record. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A student id is required' })
  }
  const parsed = contactSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const scopeFilter = await campusStudentScopeFilter(event, scope, {})
  await findScopedItem<Record<string, unknown>>(event, scope, 'campus_students', id, {
    fields: CAMPUS_STUDENT_FIELDS,
    scope: scopeFilter,
  })
  const serverToken =
    String(useRuntimeConfig(event).directusServerToken ?? '') ||
    (await directusAdminToken(event))
  const officerName =
    [scope.session.user.firstName, scope.session.user.email]
      .filter((part) => typeof part === 'string' && part.trim() !== '')
      .map((part) => String(part).trim())[0] ?? null
  const contactDate = form.contact_date ?? new Date().toISOString().slice(0, 10)
  const created = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/undergraduate_contact_logs',
    {
      method: 'POST',
      accessToken: serverToken,
      body: {
        campus_student: id,
        contact_date: contactDate,
        contact_mode: form.contact_mode,
        summary_note: form.summary_note,
        other_mode_detail:
          form.contact_mode === 'other' ? (form.other_mode_detail ?? null) : null,
        officer_name: officerName,
        created_by: scope.session.user.id,
        fellowship_attending: form.fellowship_attending,
        church_attending: form.church_attending,
        spirituality_notes: form.spirituality_notes ?? null,
        welfare_food: form.welfare_food,
        welfare_health: form.welfare_health,
        welfare_finance: form.welfare_finance,
        welfare_notes: form.welfare_notes ?? null,
        current_gp: form.current_gp ?? null,
        cgpa: form.cgpa ?? null,
        academics_notes: form.academics_notes ?? null,
      },
    },
  )
  // Every check-in carries the call/chat note recorded above, so the log
  // date is the campus student's latest check-in date.
  await updateItem(event, scope, 'campus_students', id, {
    checkin_date: contactDate,
    updated_at: new Date().toISOString(),
  }).catch(() => undefined)
  return { data: { ...created.data, id: String(created.data.id) } }
})
