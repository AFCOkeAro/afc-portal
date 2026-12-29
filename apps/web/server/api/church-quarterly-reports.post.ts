import { z } from 'zod'
import { directusFetch } from '../utils/directus'
import { canSubmitChurchReports } from '../utils/church-quarterly-reports'
import { getPortalScope, throwStoreUnavailable, throwValidation } from '../utils/portal'
import { initiativeToken } from '../utils/youth-initiatives'
import { notifyBranchSubmission } from '../utils/telegram-notify'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))

const schema = z.object({
  id: z.string().uuid().optional(),
  branch: z.string().uuid('Choose a branch'),
  quarter: z.string().regex(/^\d{4}-Q[1-4]$/, 'Choose a quarter (YYYY-Q1 to Q4)'),
  worship_activities: optional(8000),
  special_programs: optional(8000),
  outreach_evangelism: optional(8000),
  welfare_followup: optional(8000),
  member_care: optional(8000),
  infrastructure_status: optional(8000),
  ongoing_projects: optional(8000),
  recent_projects: optional(8000),
  challenges: optional(8000),
  next_quarter_plan: optional(8000),
  testimony: optional(8000),
  other_notes: optional(8000),
  status: z.enum(['draft', 'submitted']).default('draft'),
})

/**
 * POST /api/church-quarterly-reports — create/update a branch church
 * quarterly report. Only branch + quarter identify the row; every report
 * content field is optional, matching the paper quarterly return.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!canSubmitChurchReports(scope)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit branch church quarterly reports',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = await initiativeToken(event)
  try {
    const branchRes = await directusFetch<{
      data: { id: string; zone?: string | null; area?: string | null } | null
    }>(event, `/items/branches/${form.branch}`, {
      accessToken: token,
      query: { fields: 'id,zone,area' },
    }).catch(() => ({ data: null }))
    const branch = branchRes.data
    if (!branch) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That branch was not found',
        data: { code: 'not_found' },
      })
    }
    if (!scope.isArea && !scope.branchIds.includes(form.branch)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'You can only submit a report for your branch',
        data: { code: 'branch_out_of_scope' },
      })
    }
    if (
      scope.isArea &&
      scope.areaId &&
      branch.area &&
      String(branch.area) !== scope.areaId
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your area',
        data: { code: 'branch_out_of_scope' },
      })
    }

    const now = new Date().toISOString()
    const body: Record<string, unknown> = {
      branch: form.branch,
      zone: branch.zone ? String(branch.zone) : null,
      quarter: form.quarter,
      worship_activities: form.worship_activities,
      special_programs: form.special_programs,
      outreach_evangelism: form.outreach_evangelism,
      welfare_followup: form.welfare_followup,
      member_care: form.member_care,
      infrastructure_status: form.infrastructure_status,
      ongoing_projects: form.ongoing_projects,
      recent_projects: form.recent_projects,
      challenges: form.challenges,
      next_quarter_plan: form.next_quarter_plan,
      testimony: form.testimony,
      other_notes: form.other_notes,
      status: form.status,
      updated_by: scope.session.user.id,
      updated_at: now,
    }
    const submitted = form.status === 'submitted'
    let reportId = form.id ?? ''

    if (reportId) {
      const existing = await directusFetch<{
        data: { id: string; branch?: string | null } | null
      }>(event, `/items/church_quarterly_reports/${reportId}`, {
        accessToken: token,
        query: { fields: 'id,branch' },
      }).catch(() => ({ data: null }))
      if (!existing.data) {
        throw createError({
          statusCode: 404,
          statusMessage: 'That report was not found',
          data: { code: 'not_found' },
        })
      }
      if (
        existing.data.branch &&
        !scope.isArea &&
        !scope.branchIds.includes(String(existing.data.branch))
      ) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That report is outside your branch scope',
          data: { code: 'branch_out_of_scope' },
        })
      }
      await directusFetch(event, `/items/church_quarterly_reports/${reportId}`, {
        method: 'PATCH',
        accessToken: token,
        body: {
          ...body,
          submitted_by: submitted ? scope.session.user.id : null,
          submitted_at: submitted ? now : null,
        },
      })
    } else {
      const existing = await directusFetch<{ data: Array<{ id: string }> }>(
        event,
        '/items/church_quarterly_reports',
        {
          accessToken: token,
          query: {
            filter: {
              branch: { _eq: form.branch },
              quarter: { _eq: form.quarter },
            },
            fields: 'id',
            limit: 1,
          },
        },
      )
      if (existing.data?.[0]) {
        reportId = String(existing.data[0].id)
        await directusFetch(event, `/items/church_quarterly_reports/${reportId}`, {
          method: 'PATCH',
          accessToken: token,
          body: {
            ...body,
            submitted_by: submitted ? scope.session.user.id : null,
            submitted_at: submitted ? now : null,
          },
        })
      } else {
        const created = await directusFetch<{ data: { id: string } }>(
          event,
          '/items/church_quarterly_reports',
          {
            method: 'POST',
            accessToken: token,
            body: {
              ...body,
              created_by: scope.session.user.id,
              submitted_by: submitted ? scope.session.user.id : null,
              submitted_at: submitted ? now : null,
              created_at: now,
            },
          },
        )
        reportId = String(created.data.id)
      }
    }
    if (submitted) {
      await notifyBranchSubmission(event, {
        branchId: form.branch,
        title: 'Church quarterly report submitted',
        lines: [`Quarter: ${form.quarter}`],
        path: '/churches/quarterly-reports',
      }).catch(() => 0)
    }
    return { data: { id: reportId, status: form.status } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'church_quarterly_reports', '0203')
  }
})
