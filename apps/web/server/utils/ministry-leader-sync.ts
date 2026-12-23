import type { H3Event } from 'h3'
import { syncDepartmentLeader } from './department-leader'
import { listItems, type PortalScope } from './portal'

interface MinistryDepartmentRow {
  id: string
  code: string | null
  name: string | null
  branch: string | null
  zone: string | null
  area: string | null
  leader_person: string | null
}

/**
 * Pastors double as leaders for Minister (and Pastor) units at branch, zone
 * and area level (batch 75). When the branch pastor, zonal leader or area
 * overseer changes, the matching ministry units follow the new leader.
 */
export async function syncPastorMinistryLeader(
  event: H3Event,
  scope: PortalScope,
  scopeType: 'branch' | 'zone' | 'area',
  scopeId: string,
  personId: string | null,
): Promise<void> {
  const filter =
    scopeType === 'branch'
      ? { branch: { _eq: scopeId } }
      : scopeType === 'zone'
        ? { zone: { _eq: scopeId } }
        : {
            _and: [
              { branch: { _null: true } },
              { zone: { _null: true } },
              { area: { _eq: scopeId } },
            ],
          }
  const rows = await listItems<MinistryDepartmentRow>(event, scope, 'departments', {
    filter: { _and: [{ status: { _eq: 'active' } }, filter] },
    fields: ['id', 'code', 'name', 'branch', 'zone', 'area', 'leader_person'],
    limit: -1,
  }).catch(() => ({ data: [] as MinistryDepartmentRow[] }))

  for (const department of rows.data) {
    const code = String(department.code ?? '').toUpperCase()
    const name = String(department.name ?? '')
    const isMinister = code.startsWith('MINISTERS') || /^minister\b/i.test(name)
    const isPastor = code.startsWith('PASTORS') || /^pastor\b/i.test(name)
    if (!isMinister && !isPastor) continue
    await syncDepartmentLeader(event, scope, String(department.id), personId, {
      branch: department.branch ? String(department.branch) : null,
      zone: department.zone ? String(department.zone) : null,
    }).catch(() => {})
  }
}
