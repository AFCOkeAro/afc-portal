import { incomeFormSchema, toIncomePayload } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../utils/organiser'
import { throwValidation } from '../../../../utils/portal'

/** POST /api/organiser/events/:id/income — record income (budget area). */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'budget', access.readOnly)
  const parsed = incomeFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const created = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/event_income',
    {
      method: 'POST',
      body: {
        ...toIncomePayload(parsed.data, {
          branch: access.branch,
          zone: access.zone,
          recordedBy: access.context.userId,
        }),
        event: id,
      },
    },
  )
  return { data: { ...created.data, id: String(created.data.id) } }
})
