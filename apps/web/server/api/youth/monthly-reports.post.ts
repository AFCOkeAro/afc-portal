import { z } from 'zod'
import { formatFriendlyMonth } from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { initiativeToken, sessionPersonProfile } from '../../utils/youth-initiatives'
import { notifyBranchSubmission } from '../../utils/telegram-notify'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))
const count = z.coerce.number().int().min(0).max(100000).default(0)

const schema = z.object({
  id: z.string().uuid().optional(),
  branch: z.string().uuid('Choose a branch'),
  report_month: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the month'),
  reporter_name: optional(160),
  reporter_phone: optional(40),
  youth_service_held: z.boolean().default(false),
  youth_services_count: count,
  youth_attendance_total: count,
  prayer_meeting_held: z.boolean().default(false),
  prayer_meetings_count: count,
  prayer_attendance_total: count,
  outreach_held: z.boolean().default(false),
  outreach_count: count,
  outreach_types: optional(500),
  souls_won: count,
  follow_ups: count,
  campuses_covered: optional(500),
  campus_fellowships_count: count,
  campus_student_attendance: count,
  major_activities: optional(4000),
  revivals_count: count,
  special_programs: optional(4000),
  youth_initiatives: optional(4000),
  challenges: optional(4000),
  achievements: optional(4000),
  next_month_plans: optional(4000),
  status: z.enum(['draft', 'submitted', 'reviewed']).default('submitted'),
})

/** POST /api/youth/monthly-reports — create/update a branch monthly report. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit youth monthly reports',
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
    const reporter = await sessionPersonProfile(event, scope, token)
    const body: Record<string, unknown> = {
      branch: form.branch,
      zone: branch.zone ? String(branch.zone) : null,
      report_month: form.report_month,
      reporter_name: reporter.name,
      reporter_phone: reporter.phone ?? form.reporter_phone,
      youth_service_held: form.youth_service_held,
      youth_services_count: form.youth_services_count,
      youth_attendance_total: form.youth_attendance_total,
      prayer_meeting_held: form.prayer_meeting_held,
      prayer_meetings_count: form.prayer_meetings_count,
      prayer_attendance_total: form.prayer_attendance_total,
      outreach_held: form.outreach_held,
      outreach_count: form.outreach_count,
      outreach_types: form.outreach_types,
      souls_won: form.souls_won,
      follow_ups: form.follow_ups,
      campuses_covered: form.campuses_covered,
      campus_fellowships_count: form.campus_fellowships_count,
      campus_student_attendance: form.campus_student_attendance,
      major_activities: form.major_activities,
      revivals_count: form.revivals_count,
      special_programs: form.special_programs,
      youth_initiatives: form.youth_initiatives,
      challenges: form.challenges,
      achievements: form.achievements,
      next_month_plans: form.next_month_plans,
      status: form.status,
      updated_at: now,
    }
    let existingId = form.id ?? ''
    if (existingId) {
      await directusFetch(event, `/items/youth_monthly_reports/${existingId}`, {
        method: 'PATCH',
        accessToken: token,
        body: {
          ...body,
          submitted_by: scope.session.user.id,
          submitted_at: form.status === 'draft' ? null : now,
        },
      })
    } else {
      const existing = await directusFetch<{ data: Array<{ id: string }> }>(
        event,
        '/items/youth_monthly_reports',
        {
          accessToken: token,
          query: {
            filter: {
              branch: { _eq: form.branch },
              report_month: { _eq: form.report_month },
            },
            fields: 'id',
            limit: 1,
          },
        },
      )
      if (existing.data[0]) {
        existingId = String(existing.data[0].id)
        await directusFetch(event, `/items/youth_monthly_reports/${existingId}`, {
          method: 'PATCH',
          accessToken: token,
          body: {
            ...body,
            submitted_by: scope.session.user.id,
            submitted_at: form.status === 'draft' ? null : now,
          },
        })
      } else {
        const created = await directusFetch<{ data: { id: string } }>(
          event,
          '/items/youth_monthly_reports',
          {
            method: 'POST',
            accessToken: token,
            body: {
              ...body,
              submitted_by: scope.session.user.id,
              submitted_at: form.status === 'draft' ? null : now,
              created_at: now,
            },
          },
        )
        existingId = String(created.data.id)
      }
    }
    if (form.status !== 'draft') {
      await notifyBranchSubmission(event, {
        branchId: form.branch,
        includeYouthOfficers: true,
        title: 'Youth monthly report submitted',
        lines: [
          `Month: ${formatFriendlyMonth(form.report_month)}`,
          `Youth attendance: ${form.youth_attendance_total}`,
          `Prayer attendance: ${form.prayer_attendance_total}`,
          `Souls won: ${form.souls_won}`,
        ],
        path: '/youth/monthly-reports',
      }).catch(() => 0)
    }
    return { data: { id: existingId } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_monthly_reports', '0197')
  }
})
