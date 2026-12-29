import { parseWorkerRoleLabel, toProperName } from '@afc/shared'

/**
 * Worker directory model (restructure Phase 2).
 *
 * Pure shaping of scoped people rows into the Workers -> Directory hub:
 * people with at least one worker_roles office, parsed into office + year,
 * with summary counts by office/branch and a year-incomplete flag. No new
 * collection; reads stay on the existing people register.
 */
export interface WorkerDirectoryRole {
  label: string
  office: string
  year: number | null
}

export interface WorkerDirectoryRow {
  id: string
  display_name: string
  first_name: string | null
  last_name: string | null
  preferred_name: string | null
  phone: string | null
  email: string | null
  branch: string | null
  branch_name: string | null
  hq_worker_id: number | null
  membership_status: string | null
  status: string | null
  photo_file: string | null
  worker_roles: string[]
  roles: WorkerDirectoryRole[]
  offices: string[]
  has_year_gap: boolean
  appointed_year: number | null
}

export interface WorkerDirectorySummary {
  total: number
  without_year: number
  offices: string[]
  by_office: Array<{ office: string; count: number }>
  by_branch: Array<{
    branch: string | null
    branch_name: string
    count: number
  }>
}

export interface WorkerDirectoryFilters {
  search?: string
  offices?: string[]
  branches?: string[]
}

function roleLabels(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string' && raw.trim() !== ''
      ? raw.includes('{')
        ? raw
            .replace(/^\{|\}$/g, '')
            .split(',')
            .map((entry) => entry.replace(/^"|"$/g, '').trim())
        : [raw]
      : []
  const seen = new Set<string>()
  const labels: string[] = []
  for (const entry of list) {
    const label = String(entry ?? '').trim()
    if (!label || seen.has(label)) continue
    seen.add(label)
    labels.push(label)
  }
  return labels
}

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const cleaned = String(value).trim()
  return cleaned === '' ? null : cleaned
}

function displayName(row: Record<string, unknown>): string {
  const preferred = text(row.preferred_name)
  const first = text(row.first_name)
  const last = text(row.last_name)
  const name = [
    last ? toProperName(last) : '',
    preferred || first ? toProperName(preferred || first || '') : '',
  ]
    .filter(Boolean)
    .join(' ')
  return name || 'Unnamed worker'
}

export function buildWorkerDirectoryRows(
  people: Array<Record<string, unknown>>,
  branchNames: Map<string, string>,
): WorkerDirectoryRow[] {
  const rows: WorkerDirectoryRow[] = []
  for (const person of people) {
    const labels = roleLabels(person.worker_roles)
    if (labels.length === 0) continue
    const roles: WorkerDirectoryRole[] = labels.map((label) => {
      const parsed = parseWorkerRoleLabel(label)
      return { label, office: parsed.role, year: parsed.year }
    })
    const offices: string[] = []
    for (const role of roles) {
      if (!offices.includes(role.office)) offices.push(role.office)
    }
    const years = roles
      .map((role) => role.year)
      .filter((year): year is number => typeof year === 'number')
    const branchId = text(person.branch)
    const hq =
      person.hq_worker_id === null ||
      person.hq_worker_id === undefined ||
      person.hq_worker_id === ''
        ? null
        : Number(person.hq_worker_id)
    rows.push({
      id: String(person.id),
      display_name: displayName(person),
      first_name: text(person.first_name),
      last_name: text(person.last_name),
      preferred_name: text(person.preferred_name),
      phone: text(person.phone),
      email: text(person.email),
      branch: branchId,
      branch_name: branchId ? (branchNames.get(branchId) ?? null) : null,
      hq_worker_id: Number.isFinite(hq) ? hq : null,
      membership_status: text(person.membership_status),
      status: text(person.status),
      photo_file: text(person.photo_file),
      worker_roles: labels,
      roles,
      offices,
      has_year_gap: roles.some((role) => role.year === null),
      appointed_year: years.length > 0 ? Math.min(...years) : null,
    })
  }
  return rows.sort((a, b) => a.display_name.localeCompare(b.display_name))
}

export function filterWorkerDirectoryRows(
  rows: WorkerDirectoryRow[],
  filters: WorkerDirectoryFilters = {},
): WorkerDirectoryRow[] {
  const needles = (filters.search ?? '')
    .toLowerCase()
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const officeSet = new Set((filters.offices ?? []).map((value) => value.toLowerCase()))
  const branchSet = new Set((filters.branches ?? []).filter(Boolean))
  return rows.filter((row) => {
    if (branchSet.size > 0 && (!row.branch || !branchSet.has(row.branch))) return false
    if (
      officeSet.size > 0 &&
      !row.offices.some((office) => officeSet.has(office.toLowerCase()))
    ) {
      return false
    }
    if (needles.length > 0) {
      const haystack = [
        row.display_name,
        row.first_name,
        row.last_name,
        row.preferred_name,
        row.phone,
        row.email,
        row.hq_worker_id === null ? '' : String(row.hq_worker_id),
        row.branch_name,
        ...row.worker_roles,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      if (!needles.every((needle) => haystack.includes(needle))) return false
    }
    return true
  })
}

export function summarizeWorkerDirectory(
  rows: WorkerDirectoryRow[],
): WorkerDirectorySummary {
  const officeCounts = new Map<string, number>()
  const branchCounts = new Map<
    string,
    { branch: string | null; branch_name: string; count: number }
  >()
  let withoutYear = 0
  for (const row of rows) {
    if (row.has_year_gap) withoutYear += 1
    for (const office of row.offices) {
      officeCounts.set(office, (officeCounts.get(office) ?? 0) + 1)
    }
    const key = row.branch ?? ''
    const branchEntry = branchCounts.get(key)
    if (branchEntry) branchEntry.count += 1
    else {
      branchCounts.set(key, {
        branch: row.branch,
        branch_name: row.branch_name ?? 'Unassigned branch',
        count: 1,
      })
    }
  }
  const byOffice = [...officeCounts.entries()]
    .map(([office, count]) => ({ office, count }))
    .sort((a, b) => b.count - a.count || a.office.localeCompare(b.office))
  const byBranch = [...branchCounts.values()].sort(
    (a, b) => b.count - a.count || a.branch_name.localeCompare(b.branch_name),
  )
  return {
    total: rows.length,
    without_year: withoutYear,
    offices: byOffice.map((entry) => entry.office),
    by_office: byOffice,
    by_branch: byBranch,
  }
}
