import type { H3Event } from 'h3'
import { adminFetch } from './finance-templates'

export interface FinanceAreaProfile {
  areaId: string | null
  areaName: string
  overseerName: string
  overseerActing: boolean
  treasurerName: string
  treasurerActing: boolean
}

/** Display the Area without the trailing "Area" suffix ("Lagos North Area" → "Lagos North"). */
export function normalizeAreaName(value: unknown): string {
  const cleaned = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+Area$/i, '')
    .trim()
  return cleaned
}

function personName(row: Record<string, unknown> | null | undefined): string {
  if (!row) return ''
  return [row.first_name, row.last_name]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ')
    .trim()
}

/**
 * Area name, overseer and current area treasurer resolved from the portal
 * church profile (areas.overseer + area-scope treasurer appointment).
 */
export async function loadFinanceAreaProfile(
  event: H3Event,
  options: { areaId?: string | null; branchId?: string | null } = {},
): Promise<FinanceAreaProfile> {
  let areaId = options.areaId ?? null
  if (!areaId && options.branchId) {
    const branch = await adminFetch<{
      data: { id: string; area?: string | null } | null
    }>(event, `/items/branches/${encodeURIComponent(options.branchId)}`, {
      query: { fields: 'id,area' },
    }).catch(() => ({ data: null }))
    areaId = branch.data?.area ? String(branch.data.area) : null
  }
  const areasRes = await adminFetch<{
    data: Array<{
      id: string
      name: string
      code?: string | null
      overseer?: string | null
      overseer_acting?: boolean | null
      status?: string | null
      sort?: number | null
    }>
  }>(event, '/items/areas', {
    query: {
      fields: 'id,name,code,overseer,overseer_acting,status,sort',
      sort: 'sort,name',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  const areas = areasRes.data ?? []
  const area =
    (areaId ? areas.find((row) => row.id === areaId) : null) ??
    areas.find((row) => String(row.code ?? '').toUpperCase() === 'LAG-NORTH') ??
    areas.find((row) => /lagos\s+north/i.test(String(row.name ?? ''))) ??
    areas.find((row) => String(row.status ?? 'active') !== 'archived') ??
    areas[0] ??
    null

  let overseerName = ''
  if (area?.overseer) {
    const person = await adminFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/people/${encodeURIComponent(String(area.overseer))}`, {
      query: { fields: 'id,first_name,last_name' },
    }).catch(() => ({ data: null }))
    overseerName = personName(person.data)
  }

  let treasurerName = ''
  let treasurerActing = false
  const positionRes = await adminFetch<{
    data: Array<{ id: string; key?: string | null }>
  }>(event, '/items/leadership_positions', {
    query: { filter: { key: { _eq: 'treasurer' } }, fields: 'id,key', limit: 1 },
  }).catch(() => ({ data: [] }))
  const positionId = positionRes.data?.[0]?.id
  if (area?.id && positionId) {
    const appointments = await adminFetch<{
      data: Array<{ person?: string | null; acting?: boolean | null }>
    }>(event, '/items/leadership_appointments', {
      query: {
        filter: {
          _and: [
            { scope_type: { _eq: 'area' } },
            { area: { _eq: area.id } },
            { position: { _eq: positionId } },
            { status: { _eq: 'current' } },
          ],
        },
        fields: 'person,acting,started_at',
        sort: '-started_at',
        limit: 1,
      },
    }).catch(() => ({ data: [] }))
    const appointment = appointments.data?.[0]
    if (appointment?.person) {
      treasurerActing = appointment.acting === true
      const person = await adminFetch<{
        data: Record<string, unknown> | null
      }>(event, `/items/people/${encodeURIComponent(String(appointment.person))}`, {
        query: { fields: 'id,first_name,last_name' },
      }).catch(() => ({ data: null }))
      treasurerName = personName(person.data)
    }
  }

  return {
    areaId: area?.id ? String(area.id) : null,
    areaName: normalizeAreaName(area?.name) || 'Lagos North',
    overseerName,
    overseerActing: area?.overseer_acting === true,
    treasurerName,
    treasurerActing,
  }
}
