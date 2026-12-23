import type { H3Event } from 'h3'
import { computeYearOnCampus } from '@afc/shared'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'

export interface CampusLocationLite {
  id: string
  institution: string
  name: string
  town: string | null
  state: string | null
  status: string
}

export interface InstitutionDirectoryRow {
  id: string
  name: string
  town: string | null
  state: string | null
  status: string
  campuses: CampusLocationLite[]
}

/** Institution catalogue with its campuses, readable by any campus reader. */
export async function loadCampusDirectory(
  event: H3Event,
): Promise<InstitutionDirectoryRow[]> {
  const token = await directusAdminToken(event)
  const [institutions, campuses] = await Promise.all([
    directusFetch<{
      data: Array<Record<string, unknown>>
    }>(event, '/items/campus_institutions', {
      accessToken: token,
      query: {
        fields: 'id,name,town,state,status',
        sort: 'name',
        limit: -1,
      },
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
    directusFetch<{
      data: Array<Record<string, unknown>>
    }>(event, '/items/campus_campuses', {
      accessToken: token,
      query: {
        fields: 'id,institution,name,town,state,status',
        sort: 'name',
        limit: -1,
      },
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> })),
  ])

  const byInstitution = new Map<string, CampusLocationLite[]>()
  for (const row of campuses.data ?? []) {
    const institution = String(row.institution ?? '')
    if (!institution) continue
    const list = byInstitution.get(institution) ?? []
    list.push({
      id: String(row.id),
      institution,
      name: String(row.name ?? ''),
      town: row.town ? String(row.town) : null,
      state: row.state ? String(row.state) : null,
      status: String(row.status ?? 'active'),
    })
    byInstitution.set(institution, list)
  }
  return (institutions.data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name ?? ''),
    town: row.town ? String(row.town) : null,
    state: row.state ? String(row.state) : null,
    status: String(row.status ?? 'active'),
    campuses: byInstitution.get(String(row.id)) ?? [],
  }))
}

export function yearOnCampusOf(admissionYear: unknown): number | null {
  return computeYearOnCampus(
    typeof admissionYear === 'number'
      ? admissionYear
      : admissionYear != null && String(admissionYear).trim() !== ''
        ? Number(admissionYear)
        : null,
  )
}
