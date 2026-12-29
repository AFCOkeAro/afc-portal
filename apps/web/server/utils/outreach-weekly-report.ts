import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { notifyBranchSubmission } from './telegram-notify'

export interface OutreachLocationInfo {
  id: string
  name: string
  branch: string | null
  zone: string | null
  status: string | null
}

export interface WeeklyReportSaveInput {
  location: string
  weekStart: string
  personId: string | null
  body: Record<string, unknown>
  now: string
}

export async function loadOutreachLocationInfo(
  event: H3Event,
  token: string,
  id: string,
): Promise<OutreachLocationInfo | null> {
  const res = await directusFetch<{ data: OutreachLocationInfo | null }>(
    event,
    `/items/outreach_locations/${id}`,
    {
      accessToken: token,
      query: { fields: 'id,name,branch,zone,status' },
    },
  ).catch(() => ({ data: null }))
  return res.data
}

export async function saveOutreachWeeklyReport(
  event: H3Event,
  token: string,
  input: WeeklyReportSaveInput,
): Promise<string> {
  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/outreach_weekly_reports',
    {
      accessToken: token,
      query: {
        filter: {
          _and: [
            { location: { _eq: input.location } },
            { week_start: { _eq: input.weekStart } },
            input.personId
              ? { secretary_person: { _eq: input.personId } }
              : { secretary_person: { _null: true } },
          ],
        },
        fields: 'id',
        limit: 1,
      },
    },
  )
  if (existing.data?.[0]) {
    const id = String(existing.data[0].id)
    await directusFetch(event, `/items/outreach_weekly_reports/${id}`, {
      method: 'PATCH',
      accessToken: token,
      body: input.body,
    })
    return id
  }
  const created = await directusFetch<{ data: { id: string } }>(
    event,
    '/items/outreach_weekly_reports',
    {
      method: 'POST',
      accessToken: token,
      body: { ...input.body, created_at: input.now },
    },
  )
  return String(created.data.id)
}

export async function notifyOutreachWeeklyReport(
  event: H3Event,
  location: OutreachLocationInfo,
  input: {
    title: string
    weekStart: string
    secretaryName: string | null
    visited: boolean
    nothingToReport: boolean
  },
): Promise<void> {
  if (!location.branch) return
  await notifyBranchSubmission(event, {
    branchId: String(location.branch),
    title: input.title,
    lines: [
      `School: ${location.name}`,
      `Week starting: ${input.weekStart}`,
      `Secretary: ${input.secretaryName ?? '—'}`,
      input.nothingToReport
        ? 'Visited — nothing to report'
        : input.visited
          ? 'Visited'
          : 'Not visited',
    ],
    path: '/avs?tab=weekly',
  }).catch(() => 0)
}

export async function loadOutreachLocationsList(
  event: H3Event,
  token: string,
  filter: Record<string, unknown>,
  fields: string,
): Promise<Array<Record<string, unknown>>> {
  const [locations, branches] = await Promise.all([
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/outreach_locations',
      { accessToken: token, query: { filter, fields, sort: 'name', limit: 500 } },
    ).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ id: string; name: string }> }>(
      event,
      '/items/branches',
      { accessToken: token, query: { fields: 'id,name', limit: -1 } },
    ).catch(() => ({ data: [] })),
  ])
  const names = new Map(
    (branches.data ?? []).map((row) => [String(row.id), String(row.name ?? '')]),
  )
  return (locations.data ?? []).map((row) => {
    const branch = row.branch ? String(row.branch) : null
    return {
      ...row,
      branch,
      branch_name: branch ? (names.get(branch) ?? null) : null,
    }
  })
}
