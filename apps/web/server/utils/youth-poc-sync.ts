import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { initiativeToken } from './youth-initiatives'

interface OfficerRow {
  id: string
  person?: string | null
  role?: string | null
  scope_level?: string | null
  branch?: string | null
  zone?: string | null
  is_zone_officer?: boolean | null
  status?: string | null
}

interface PersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  email?: string | null
  phone?: string | null
  branch?: string | null
}

interface PocRow {
  id: string
  youth_officer?: string | null
  person?: string | null
  role?: string | null
  branch?: string | null
  zone?: string | null
  source?: string | null
}

function personName(person: PersonRow | undefined): string {
  if (!person) return 'Unnamed'
  const first = String(person.first_name ?? '').trim()
  const last = String(person.last_name ?? '').trim()
  const preferred = String(person.preferred_name ?? '').trim()
  return [preferred || first, last].filter(Boolean).join(' ').trim() || 'Unnamed'
}

/**
 * Ensure every active branch and zonal youth officer also exists in the
 * youth POC register (board Dec 2026). Idempotent; best-effort so a sync
 * failure never breaks the POC directory read.
 */
export async function syncPocsFromYouthOfficers(event: H3Event): Promise<void> {
  try {
    const token = await initiativeToken(event)
    const officersRes = await directusFetch<{ data: OfficerRow[] }>(
      event,
      '/items/youth_officers',
      {
        accessToken: token,
        query: {
          fields: 'id,person,role,scope_level,branch,zone,is_zone_officer,status',
          limit: -1,
        },
      },
    )
    const officers = (officersRes.data ?? []).filter(
      (officer) =>
        officer.person &&
        officer.status !== 'inactive' &&
        (officer.scope_level === 'branch' ||
          officer.scope_level === 'zone' ||
          officer.is_zone_officer === true),
    )
    if (officers.length === 0) return

    const [peopleRes, pocsRes] = await Promise.all([
      directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
        accessToken: token,
        query: {
          fields: 'id,first_name,last_name,preferred_name,email,phone,branch',
          limit: -1,
        },
      }),
      directusFetch<{ data: PocRow[] }>(event, '/items/youth_pocs', {
        accessToken: token,
        query: {
          fields: 'id,youth_officer,person,role,branch,zone,source',
          limit: -1,
        },
      }),
    ])
    const people = new Map((peopleRes.data ?? []).map((p) => [String(p.id), p]))
    const existing = pocsRes.data ?? []
    const now = new Date().toISOString()

    for (const officer of officers) {
      const personId = String(officer.person)
      const person = people.get(personId)
      if (!person) continue
      const role =
        officer.scope_level === 'zone' || officer.is_zone_officer === true
          ? 'zonal_rep'
          : 'branch_youth_leader'
      const branch =
        officer.scope_level === 'branch' && officer.branch ? String(officer.branch) : null
      const zone = officer.zone ? String(officer.zone) : null
      const linked =
        existing.find(
          (poc) => poc.youth_officer && String(poc.youth_officer) === String(officer.id),
        ) ??
        existing.find(
          (poc) =>
            !poc.youth_officer &&
            poc.person &&
            String(poc.person) === personId &&
            poc.role === role &&
            String(poc.branch ?? '') === String(branch ?? '') &&
            String(poc.zone ?? '') === String(zone ?? ''),
        )
      const body = {
        name: personName(person),
        role,
        person: personId,
        email: person.email ?? null,
        phone: person.phone ?? null,
        branch,
        zone,
        status: 'active',
        notes: `Auto-added from youth officer: ${String(officer.role ?? '').replace(/_/g, ' ')} (${officer.scope_level})`,
        source: 'youth_officer',
        youth_officer: String(officer.id),
        updated_at: now,
      }
      if (linked) {
        await directusFetch(event, `/items/youth_pocs/${linked.id}`, {
          method: 'PATCH',
          accessToken: token,
          body: {
            ...body,
            notes: linked.source === 'youth_officer' ? body.notes : undefined,
          },
        }).catch(() => null)
      } else {
        const created = await directusFetch<{ data: { id: string } }>(
          event,
          '/items/youth_pocs',
          {
            method: 'POST',
            accessToken: token,
            body: { ...body, created_at: now },
          },
        ).catch(() => null)
        if (created?.data?.id) {
          existing.push({
            id: String(created.data.id),
            youth_officer: String(officer.id),
            person: personId,
            role,
            branch,
            zone,
            source: 'youth_officer',
          })
        }
      }
    }
  } catch {
    // POC auto-sync is a convenience; the directory still renders.
  }
}
