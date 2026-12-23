import { z } from 'zod'
import type { ChecklistGroup } from '@afc/shared'
import { getPortalScope, requireCan, throwValidation } from '../../../../utils/portal'
import { saveChecklistTemplate } from '../../../../utils/youth-checklists'

const itemSchema = z.object({
  key: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(300),
})
const groupSchema = z.object({
  key: z.string().trim().min(1).max(60),
  title: z.string().trim().min(1).max(160),
  items: z.array(itemSchema).min(1).max(100),
})
const schema = z.object({
  year: z.number().int().min(0).max(2100),
  groups: z.array(groupSchema).min(1).max(30),
})

/** PUT /api/youth/trackers/checklists/template — edit one year's checklist template (year 0 = all-years default). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'update')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const { year, groups } = parsed.data

  const groupKeys = new Set<string>()
  const itemKeys = new Set<string>()
  for (const group of groups) {
    if (groupKeys.has(group.key)) {
      throw createError({
        statusCode: 400,
        statusMessage: `Repeated group key: ${group.key}`,
        data: {
          code: 'validation_error',
          fields: { groups: 'Group keys must be unique' },
        },
      })
    }
    groupKeys.add(group.key)
    for (const item of group.items) {
      if (itemKeys.has(item.key)) {
        throw createError({
          statusCode: 400,
          statusMessage: `Repeated checklist item key: ${item.key}`,
          data: {
            code: 'validation_error',
            fields: { groups: 'Item keys must be unique' },
          },
        })
      }
      itemKeys.add(item.key)
    }
  }
  const saved = await saveChecklistTemplate(
    event,
    year,
    groups as ChecklistGroup[],
    scope.session.user.id,
  )
  return { data: { year, groups: saved, custom: true } }
})
