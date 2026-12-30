import type { H3Event } from 'h3'
import { directusFetch } from './directus'

export interface BranchAreaFields {
  area?: string | null
  zone?: string | null
}

export async function branchAreaIdFromRow(
  event: H3Event,
  token: string,
  row: BranchAreaFields | null | undefined,
): Promise<string> {
  if (!row) return ''
  if (row.area) return String(row.area)
  const zoneId = row.zone ? String(row.zone) : ''
  if (!zoneId) return ''
  const zone = await directusFetch<{ data: { area?: string | null } | null }>(
    event,
    `/items/zones/${encodeURIComponent(zoneId)}`,
    { accessToken: token, query: { fields: 'area' } },
  ).catch(() => ({ data: null }))
  return zone.data?.area ? String(zone.data.area) : ''
}

export async function resolveBranchAreaId(
  event: H3Event,
  token: string,
  branchId: string,
): Promise<string> {
  if (!branchId) return ''
  const branch = await directusFetch<{ data: BranchAreaFields | null }>(
    event,
    `/items/branches/${encodeURIComponent(branchId)}`,
    { accessToken: token, query: { fields: 'area,zone' } },
  ).catch(() => ({ data: null }))
  return branchAreaIdFromRow(event, token, branch.data)
}

export async function listAreaBranchIds(
  event: H3Event,
  token: string,
  areaId: string,
): Promise<string[]> {
  if (!areaId) return []
  const res = await directusFetch<{
    data: Array<{ id: string; status?: string | null }>
  }>(event, '/items/branches', {
    accessToken: token,
    query: {
      filter: { area: { _eq: areaId } },
      fields: 'id,status',
      limit: -1,
    },
  }).catch(() => ({ data: [] as Array<{ id: string; status?: string | null }> }))
  return (res.data ?? [])
    .filter((row) => !row.status || String(row.status) === 'active')
    .map((row) => String(row.id))
}
