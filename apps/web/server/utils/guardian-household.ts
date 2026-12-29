import type { H3Event } from 'h3'
import { directusFetch } from './directus'

export const GUARDIAN_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface GuardianPersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  date_of_birth?: string | null
  is_minor?: boolean | null
  status?: string | null
  household?: string | null
  household_role?: string | null
  branch?: string | null
  phone?: string | null
  guardian?: string | null
}

const PERSON_FIELDS =
  'id,first_name,last_name,date_of_birth,is_minor,status,household,household_role,branch,phone,guardian'

function ageFromDob(value: string | null | undefined): number | null {
  if (!value) return null
  const born = new Date(`${String(value).slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(born.getTime())) return null
  const now = new Date()
  let age = now.getUTCFullYear() - born.getUTCFullYear()
  const month = now.getUTCMonth() - born.getUTCMonth()
  if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) age -= 1
  return age
}

export function isAdultGuardianRow(row: GuardianPersonRow): boolean {
  if (row.is_minor === true) return false
  const age = ageFromDob(row.date_of_birth)
  if (age !== null && age < 18) return false
  return true
}

export function isEligibleGuardianRow(row: GuardianPersonRow): boolean {
  return String(row.status ?? 'active') === 'active' && isAdultGuardianRow(row)
}

function guardianError(code: string, statusMessage: string, fieldMessage: string): never {
  throw createError({
    statusCode: 422,
    statusMessage,
    data: {
      code,
      fields: { guardian: fieldMessage },
    },
  })
}

async function fetchPerson(
  event: H3Event,
  token: string,
  personId: string,
): Promise<GuardianPersonRow | null> {
  const res = await directusFetch<{ data: GuardianPersonRow | null }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: token,
      query: { fields: PERSON_FIELDS },
    },
  ).catch(() => ({ data: null }))
  return res.data ?? null
}

export async function validateGuardianForPerson(
  event: H3Event,
  token: string,
  guardianId: string | null | undefined,
  personId?: string | null,
): Promise<GuardianPersonRow | null> {
  const id = String(guardianId ?? '').trim()
  if (!id) return null
  if (!GUARDIAN_UUID_PATTERN.test(id)) {
    guardianError(
      'validation_error',
      'Choose the guardian from an existing adult person record',
      'Select an adult guardian record from People',
    )
  }
  if (personId && id === personId) {
    guardianError(
      'guardian_self',
      'A person cannot be their own guardian',
      'Choose a different adult guardian',
    )
  }
  const guardian = await fetchPerson(event, token, id)
  if (!guardian) {
    guardianError(
      'guardian_not_found',
      'That guardian record was not found',
      'Choose an existing adult guardian record',
    )
  }
  if (String(guardian.status ?? 'active') !== 'active') {
    guardianError(
      'guardian_inactive',
      'The guardian record must be active',
      'Choose an active adult guardian record',
    )
  }
  if (!isAdultGuardianRow(guardian)) {
    guardianError(
      'guardian_minor',
      'A guardian must be an adult (18+), not another minor',
      'Choose an adult (18+) guardian, not another minor',
    )
  }

  // Walk the guardian chain to stop multi-step cycles as well as A <-> B.
  // The database trigger repeats this check as the final boundary.
  if (personId) {
    const seen = new Set<string>([guardian.id])
    let nextId = String(guardian.guardian ?? '').trim()
    for (let depth = 0; nextId && depth < 32; depth += 1) {
      if (nextId === personId) {
        guardianError(
          'guardian_cycle',
          'That guardian chain points back to this person',
          'Choose a different adult guardian',
        )
      }
      if (!GUARDIAN_UUID_PATTERN.test(nextId) || seen.has(nextId)) break
      seen.add(nextId)
      const next = await fetchPerson(event, token, nextId)
      if (!next) break
      nextId = String(next.guardian ?? '').trim()
    }
  }
  return guardian
}

function normalizeNamePart(value: string | null | undefined): string {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function nameTokens(value: string | null | undefined): string[] {
  return normalizeNamePart(value)
    .split(/\s+/)
    .filter((token) => token.length > 0 && !['mr', 'mrs', 'miss', 'and'].includes(token))
}

function surnameTokens(value: string | null | undefined): string[] {
  return nameTokens(value)
}

function personNameTokens(person: GuardianPersonRow): Set<string> {
  return new Set([
    ...surnameTokens(person.last_name),
    ...surnameTokens(person.first_name),
  ])
}

/**
 * True when the child's surname matches the guardian's family name. The stored
 * imports sometimes reverse first/last names, so compare surname tokens
 * against both name fields, and strip honorifics such as "Mr and Mrs".
 */
export function sameGuardianFamilyName(
  child: GuardianPersonRow,
  guardian: GuardianPersonRow,
): boolean {
  const childSurnames = surnameTokens(child.last_name)
  const guardianNames = personNameTokens(guardian)
  if (childSurnames.length === 0 || guardianNames.size === 0) return true
  return childSurnames.some((token) => guardianNames.has(token))
}

export function guardianChildRole(
  child: GuardianPersonRow,
  guardian: GuardianPersonRow,
): 'child' | 'relative' {
  return sameGuardianFamilyName(child, guardian) ? 'child' : 'relative'
}

function cleanFamilySurname(
  guardian: GuardianPersonRow,
  child: GuardianPersonRow,
): string {
  const raw =
    String(guardian.last_name ?? '').trim() || String(child.last_name ?? '').trim()
  const cleaned = raw
    .replace(/^(?:(?:mr|mrs|miss|dr|pastor|and)\.?\s+)+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || 'Family'
}

async function updatePerson(
  event: H3Event,
  token: string,
  personId: string,
  body: Record<string, unknown>,
): Promise<void> {
  await directusFetch(event, `/items/people/${personId}`, {
    method: 'PATCH',
    accessToken: token,
    body,
  })
}

async function householdHasRole(
  event: H3Event,
  token: string,
  householdId: string,
  role: string,
  excludePersonId?: string,
): Promise<boolean> {
  const res = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/people',
    {
      accessToken: token,
      query: {
        filter: {
          _and: [
            { household: { _eq: householdId } },
            { household_role: { _eq: role } },
            ...(excludePersonId ? [{ id: { _neq: excludePersonId } }] : []),
          ],
        },
        fields: 'id',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ id: string }> }))
  return (res.data ?? []).length > 0
}

export interface GuardianHouseholdResult {
  householdId: string | null
  created: boolean
}

/**
 * Keep guardian/child relationships linked to a household automatically.
 * - Create a household when neither side has one (guardian = head).
 * - Join the child to the guardian's existing household when needed.
 * - Join the guardian to the child's existing household when needed.
 * - Use role "relative" when the surnames differ; otherwise "child".
 */
export async function ensureGuardianHousehold(
  event: H3Event,
  token: string,
  childId: string,
  guardianId: string | null | undefined,
): Promise<GuardianHouseholdResult | null> {
  const gid = String(guardianId ?? '').trim()
  if (!childId || !gid || !token) return null
  const [child, guardian] = await Promise.all([
    fetchPerson(event, token, childId),
    fetchPerson(event, token, gid),
  ])
  if (!child || !guardian) return null
  const childRole = guardianChildRole(child, guardian)

  if (child.household && guardian.household) {
    if (child.household !== guardian.household) {
      return { householdId: String(child.household), created: false }
    }
    const current = String(child.household_role ?? '')
    if (['', 'child', 'relative'].includes(current) && current !== childRole) {
      await updatePerson(event, token, childId, { household_role: childRole })
    }
    return { householdId: String(child.household), created: false }
  }

  if (guardian.household && !child.household) {
    await updatePerson(event, token, childId, {
      household: guardian.household,
      household_role: childRole,
    })
    return { householdId: String(guardian.household), created: false }
  }

  if (!guardian.household && child.household) {
    const householdRes = await directusFetch<{
      data: { id: string; household_head?: string | null } | null
    }>(event, `/items/households/${String(child.household)}`, {
      accessToken: token,
      query: { fields: 'id,household_head' },
    }).catch(() => ({ data: null }))
    const household = householdRes.data
    const householdId = String(child.household)
    let guardianRole: string
    if (!household?.household_head) {
      guardianRole = 'head_of_household'
    } else if (childRole === 'relative') {
      guardianRole = 'relative'
    } else {
      const hasSpouse = await householdHasRole(
        event,
        token,
        householdId,
        'spouse',
        guardian.id,
      )
      guardianRole = hasSpouse ? 'relative' : 'spouse'
    }
    await updatePerson(event, token, guardian.id, {
      household: householdId,
      household_role: guardianRole,
    })
    if (guardianRole === 'head_of_household' && household) {
      await directusFetch(event, `/items/households/${householdId}`, {
        method: 'PATCH',
        accessToken: token,
        body: {
          household_head: guardian.id,
          primary_contact: guardian.id,
        },
      }).catch(() => null)
    }
    return { householdId, created: false }
  }

  // Neither has a household: create one with the guardian as head.
  const surname = cleanFamilySurname(guardian, child)
  const branch = guardian.branch || child.branch || null
  const created = await directusFetch<{ data: { id: string } }>(
    event,
    '/items/households',
    {
      method: 'POST',
      accessToken: token,
      body: {
        name: `${surname} family`,
        branch,
        household_head: guardian.id,
        primary_contact: guardian.id,
        phone: guardian.phone || child.phone || null,
        status: 'active',
        notes: 'Auto-created from guardian/child relationship',
      },
    },
  )
  const householdId = String(created.data?.id ?? '')
  if (!householdId) return null
  await updatePerson(event, token, guardian.id, {
    household: householdId,
    household_role: 'head_of_household',
  })
  await updatePerson(event, token, child.id, {
    household: householdId,
    household_role: childRole,
  })
  return { householdId, created: true }
}
