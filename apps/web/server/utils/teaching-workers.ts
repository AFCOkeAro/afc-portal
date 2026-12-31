import type { H3Event } from 'h3'
import { directusAdminToken } from './directus-admin'
import { fetchTransferredOutIds } from './worker-availability'
import {
  findScopedItem,
  listItems,
  mergeFilters,
  scopeFilter,
  type PortalScope,
} from './portal'

/**
 * Teaching workers (Sunday School, Dec 2026): only workers carrying a
 * Teacher, Minister or Pastor label in people.worker_roles may be mapped
 * as a class teacher/assistant or marked at a Teacher's Conference.
 */
export function isTeachingWorker(row: { worker_roles?: unknown }): boolean {
  const raw = row.worker_roles
  const roles = Array.isArray(raw)
    ? raw.map((entry) => String(entry ?? ''))
    : typeof raw === 'string' && raw.trim() !== ''
      ? [raw]
      : []
  return roles.some((label) => /teacher|minister|pastor/i.test(label))
}

export type TeachingWorkerUnavailableReason = 'disciplined' | 'transferred'

export interface TeachingWorker {
  id: string
  name: string
  phone: string | null
  branch: string | null
  worker_roles: string[]
  conference_status: string | null
  person_status: string | null
  unavailable_reason: TeachingWorkerUnavailableReason | null
  attendance_blocked: boolean
}

export async function fetchTeachingWorkers(
  event: H3Event,
  scope: PortalScope,
  branchId?: string | null,
  options: { includeUnavailable?: boolean } = {},
): Promise<TeachingWorker[]> {
  if (branchId && !scope.isArea && !scope.branchIds.includes(branchId)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const rows = await listItems<Record<string, unknown>>(event, scope, 'people', {
    filter: mergeFilters(
      branchId ? { branch: { _eq: branchId } } : undefined,
      scopeFilter(scope),
    ),
    fields: [
      'id',
      'first_name',
      'last_name',
      'preferred_name',
      'phone',
      'branch',
      'worker_roles',
      'status',
      'conference_status',
    ],
    limit: -1,
  }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  const base = rows.data.filter(
    (row) => row.status !== 'archived' && isTeachingWorker(row),
  )
  const transferred = await fetchTransferredOutIds(event, base)
  const mapped = base.map((row): TeachingWorker => {
    const id = String(row.id)
    const personStatus = typeof row.status === 'string' ? row.status : null
    const unavailableReason: TeachingWorkerUnavailableReason | null =
      personStatus === 'disciplined'
        ? 'disciplined'
        : transferred.has(id)
          ? 'transferred'
          : null
    return {
      id,
      name:
        [row.last_name, row.preferred_name || row.first_name]
          .filter(Boolean)
          .join(' ')
          .trim() || 'Unnamed worker',
      phone: typeof row.phone === 'string' ? row.phone : null,
      branch: row.branch ? String(row.branch) : null,
      conference_status:
        typeof row.conference_status === 'string' && row.conference_status
          ? row.conference_status
          : null,
      worker_roles: Array.isArray(row.worker_roles)
        ? row.worker_roles.map((role) => String(role))
        : [],
      person_status: personStatus,
      unavailable_reason: unavailableReason,
      attendance_blocked: unavailableReason !== null,
    }
  })
  // Approved/completed transfers remove a worker from every teachers list
  // (branch, Teacher's Conference and conference-centre roster). Discipline
  // remains an unavailable list item for the conference detail.
  return mapped
    .filter((row) => row.unavailable_reason !== 'transferred')
    .filter((row) => options.includeUnavailable === true || !row.attendance_blocked)
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function assertTeachingWorker(
  event: H3Event,
  scope: PortalScope,
  personId: string,
): Promise<Record<string, unknown>> {
  const person = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'people',
    personId,
    {
      fields: ['id', 'worker_roles', 'first_name', 'last_name', 'status', 'branch'],
    },
  )
  if (String(person.status ?? 'active') === 'disciplined') {
    throw createError({
      statusCode: 422,
      statusMessage:
        'A worker on discipline cannot be assigned or marked for attendance until the discipline is lifted',
      data: {
        code: 'worker_unavailable',
        fields: { teacher_person: 'Worker is on discipline' },
      },
    })
  }
  const transferred = await fetchTransferredOutIds(event, [person])
  if (transferred.has(String(person.id))) {
    throw createError({
      statusCode: 422,
      statusMessage:
        'A transferred worker cannot be assigned or marked for attendance in this branch',
      data: {
        code: 'worker_unavailable',
        fields: { teacher_person: 'Worker has been transferred out' },
      },
    })
  }
  if (!isTeachingWorker(person)) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'Only workers labelled Teacher, Minister or Pastor can teach a Sunday School class',
      data: {
        code: 'not_teaching_worker',
        fields: {
          teacher_person: 'Choose a worker labelled Teacher, Minister or Pastor',
        },
      },
    })
  }
  return person
}

export async function sundaySchoolServerToken(event: H3Event): Promise<string> {
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (serverToken) return serverToken
  return directusAdminToken(event)
}
