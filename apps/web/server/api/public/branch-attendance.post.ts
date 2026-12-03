import { createError } from 'h3'
import { directusFetch } from '../../utils/directus'
import {
  branchAttendanceSubmissionSchema,
  findKioskCode,
  kioskTotal,
} from '../../utils/branch-attendance'

interface SessionRow {
  id: string
}

async function listOne<T>(
  event: Parameters<typeof directusFetch>[0],
  path: string,
  token: string,
  filter: Record<string, unknown>,
  fields: string,
): Promise<T | null> {
  const response = await directusFetch<{ data: T[] }>(event, path, {
    accessToken: token,
    query: { filter, fields, limit: 1 },
  })
  return response.data[0] ?? null
}

/**
 * POST /api/public/branch-attendance
 *
 * The no-login branch kiosk. The secret code is the gate: it resolves to one
 * branch, one service date and one service type. The route writes the same
 * rows the staff Attendance page reads, so the branch report and the Sunday
 * service report agree.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const token = String(config.directusServerToken ?? '')
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The attendance kiosk is not configured',
      data: { code: 'kiosk_unavailable' },
    })
  }

  const parsed = branchAttendanceSubmissionSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the attendance figures',
      data: { code: 'invalid_attendance', fields: parsed.error.flatten().fieldErrors },
    })
  }
  const input = parsed.data
  const codeRow = await findKioskCode(event, input.code)
  if (!codeRow) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That code is not valid or has expired',
      data: { code: 'kiosk_code_invalid' },
    })
  }

  const date = String(codeRow.service_date).slice(0, 10)
  const serviceType = codeRow.service_type
  if (serviceType === 'sunday' && new Date(`${date}T00:00:00Z`).getUTCDay() !== 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'This code is for a Sunday service but the date is not a Sunday',
      data: { code: 'kiosk_date_mismatch' },
    })
  }

  const total = kioskTotal(input)
  const sessionType = serviceType === 'sunday' ? 'sunday_service' : 'special'
  const sessionName = serviceType === 'sunday' ? 'Sunday Service' : 'Special Service'
  const headcounts = {
    headcount_men: input.men,
    headcount_women: input.women,
    headcount_children: input.children,
    headcount_teens: input.teens,
    headcount_youth: input.youth,
    headcount_adults: input.men + input.women,
    headcount_visitors: input.newcomers_male + input.newcomers_female,
    headcount_total: total,
  }

  // 1. Sunday/special service header (the Services report's source).
  const service = await listOne<{ id: string }>(
    event,
    '/items/sunday_services',
    token,
    {
      branch: { _eq: codeRow.branch },
      service_date: { _eq: date },
      service_type: { _eq: serviceType },
    },
    'id',
  )
  let serviceId = service?.id ?? ''
  if (serviceId) {
    await directusFetch(event, `/items/sunday_services/${serviceId}`, {
      method: 'PATCH',
      accessToken: token,
      body: {
        total_attendance: total,
        status: 'completed',
      },
    })
  } else {
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/sunday_services',
      {
        method: 'POST',
        accessToken: token,
        body: {
          branch: codeRow.branch,
          service_date: date,
          service_type: serviceType,
          total_attendance: total,
          status: 'completed',
          notes: 'Recorded from the branch attendance kiosk',
        },
      },
    )
    serviceId = created.data.id
  }

  // 2. Attendance session (the Attendance page's source).
  const session = await listOne<SessionRow>(
    event,
    '/items/attendance_sessions',
    token,
    {
      branch: { _eq: codeRow.branch },
      session_date: { _eq: date },
      session_type: { _eq: sessionType },
      event: { _null: true },
    },
    'id',
  )
  let sessionId = session?.id ?? ''
  if (sessionId) {
    await directusFetch(event, `/items/attendance_sessions/${sessionId}`, {
      method: 'PATCH',
      accessToken: token,
      body: {
        ...headcounts,
        recorded_at: new Date().toISOString(),
      },
    })
  } else {
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/attendance_sessions',
      {
        method: 'POST',
        accessToken: token,
        body: {
          branch: codeRow.branch,
          session_date: date,
          session_type: sessionType,
          session_name: sessionName,
          public_visible: true,
          requires_checkout: false,
          idempotency_key: `kiosk:${codeRow.branch}:${date}:${serviceType}`,
          recorded_at: new Date().toISOString(),
          ...headcounts,
        },
      },
    )
    sessionId = created.data.id
  }

  // 3. Category rows. Zero is written over a previous value; a zero on a
  // first submission creates no row.
  const rows: Array<{ category: string; sex: string; count: number }> = [
    { category: 'adults', sex: 'male', count: input.men },
    { category: 'adults', sex: 'female', count: input.women },
    { category: 'children', sex: 'unspecified', count: input.children },
    { category: 'teens', sex: 'unspecified', count: input.teens },
    { category: 'youth', sex: 'unspecified', count: input.youth },
    { category: 'newcomers', sex: 'male', count: input.newcomers_male },
    { category: 'newcomers', sex: 'female', count: input.newcomers_female },
  ]
  for (const row of rows) {
    const existing = await listOne<{ id: string }>(
      event,
      '/items/attendance_counts',
      token,
      {
        session: { _eq: sessionId },
        category: { _eq: row.category },
        sex: { _eq: row.sex },
      },
      'id',
    )
    if (existing) {
      await directusFetch(event, `/items/attendance_counts/${existing.id}`, {
        method: 'PATCH',
        accessToken: token,
        body: { count: row.count },
      })
    } else if (row.count > 0) {
      await directusFetch(event, '/items/attendance_counts', {
        method: 'POST',
        accessToken: token,
        body: {
          session: sessionId,
          category: row.category,
          sex: row.sex,
          count: row.count,
        },
      })
    }
  }

  // 4. Audit + code use. No staff user is signed in, so actor_user stays null.
  await directusFetch(event, '/items/sunday_service_events', {
    method: 'POST',
    accessToken: token,
    body: {
      service: serviceId,
      event_type: 'status_changed',
      detail: `Attendance recorded from the branch kiosk: ${total}`,
    },
  }).catch(() => undefined)
  await directusFetch(event, `/items/branch_attendance_codes/${codeRow.id}`, {
    method: 'PATCH',
    accessToken: token,
    body: {
      last_used_at: new Date().toISOString(),
      use_count: Number(codeRow.use_count ?? 0) + 1,
    },
  }).catch(() => undefined)

  return {
    data: {
      branch: codeRow.branch,
      service_date: date,
      service_type: serviceType,
      total_attendance: total,
    },
  }
})
