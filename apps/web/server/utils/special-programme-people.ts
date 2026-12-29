import type { H3Event } from 'h3'
import { directusFetch } from './directus'

export interface SpecialProgrammePersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  branch?: string | null
  household?: string | null
}

export interface SpecialProgrammePeopleInput {
  branchId: string | null
  zoneId: string | null
  sheetDate: string
  programme: string
  primaryPerson?: string | null
  secondaryPerson?: string | null
  primaryName?: string | null
  secondaryName?: string | null
  linkedHousehold?: string | null
  markMarried?: boolean
  createHousehold?: boolean
  householdName?: string | null
  markDeceased?: boolean
  /** Restrict linked people to these branches (area-allowed for wedding/funeral). */
  allowedBranchIds?: string[] | null
}

export interface SpecialProgrammePeopleResult {
  linkedHousehold: string | null
  householdAction: string | null
  primaryPersonRow: SpecialProgrammePersonRow | null
  secondaryPersonRow: SpecialProgrammePersonRow | null
}

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

export function specialPersonDisplayName(row: SpecialProgrammePersonRow | null): string {
  if (!row) return ''
  return (
    String(row.preferred_name ?? '').trim() ||
    `${String(row.first_name ?? '').trim()} ${String(row.last_name ?? '').trim()}`.trim() ||
    'Person'
  )
}

async function fetchPerson(
  event: H3Event,
  token: string,
  id: string | null | undefined,
): Promise<SpecialProgrammePersonRow | null> {
  if (!id) return null
  const res = await directusFetch<{ data: SpecialProgrammePersonRow | null }>(
    event,
    `/items/people/${encodeURIComponent(id)}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,first_name,last_name,preferred_name,branch,household,marital_status,status,life_status',
      },
    },
  ).catch(() => ({ data: null }))
  return res.data ?? null
}

async function patchPerson(
  event: H3Event,
  token: string,
  personId: string,
  fields: Record<string, unknown>,
  now: string,
): Promise<void> {
  await directusFetch(event, `/items/people/${encodeURIComponent(personId)}`, {
    method: 'PATCH',
    accessToken: token,
    body: { ...fields, updated_at: now },
  })
}

/**
 * Shared special-programme side effects for weekly capture and report edits:
 * wedding person links -> marital_status married + household creation/links;
 * funeral deceased person -> status/life_status deceased.
 */
export async function applySpecialProgrammePeople(
  event: H3Event,
  token: string,
  input: SpecialProgrammePeopleInput,
): Promise<SpecialProgrammePeopleResult> {
  const now = new Date().toISOString()
  const primaryPersonRow = await fetchPerson(event, token, input.primaryPerson)
  const secondaryPersonRow = await fetchPerson(event, token, input.secondaryPerson)
  if (input.allowedBranchIds && input.allowedBranchIds.length > 0) {
    const allowed = new Set(input.allowedBranchIds.map(String))
    for (const row of [primaryPersonRow, secondaryPersonRow]) {
      if (row?.branch && !allowed.has(String(row.branch))) {
        throw createError({
          statusCode: 422,
          statusMessage: 'A linked person must belong to the selected branch or its area',
          data: { code: 'special_person_branch_mismatch' },
        })
      }
    }
  }
  let linkedHousehold = input.linkedHousehold ?? null
  let householdAction: string | null = null

  if (input.programme === 'wedding' && input.createHousehold === true) {
    const primaryLabel =
      specialPersonDisplayName(primaryPersonRow) ||
      cleanText(input.primaryName) ||
      'Groom'
    const secondaryLabel =
      specialPersonDisplayName(secondaryPersonRow) ||
      cleanText(input.secondaryName) ||
      'Bride'
    const householdName =
      cleanText(input.householdName) || `${primaryLabel} & ${secondaryLabel}`
    const sharedExisting =
      primaryPersonRow?.household &&
      secondaryPersonRow?.household &&
      primaryPersonRow.household === secondaryPersonRow.household
        ? primaryPersonRow.household
        : null
    if (!linkedHousehold && sharedExisting) linkedHousehold = sharedExisting
    if (linkedHousehold) {
      await directusFetch(
        event,
        `/items/households/${encodeURIComponent(linkedHousehold)}`,
        {
          method: 'PATCH',
          accessToken: token,
          body: {
            ...(cleanText(input.householdName)
              ? { name: cleanText(input.householdName) }
              : {}),
            wedding_date: input.sheetDate,
            household_head: input.primaryPerson ?? input.secondaryPerson ?? null,
            updated_at: now,
          },
        },
      ).catch(() => null)
      householdAction = 'updated'
    } else {
      const created = await directusFetch<{ data: { id: string | number } }>(
        event,
        '/items/households',
        {
          method: 'POST',
          accessToken: token,
          body: {
            name: householdName.slice(0, 255),
            branch: input.branchId,
            zone: input.zoneId,
            wedding_date: input.sheetDate,
            household_head: input.primaryPerson ?? input.secondaryPerson ?? null,
            single_parent: false,
            status: 'active',
            created_at: now,
            updated_at: now,
          },
        },
      )
      linkedHousehold = String(created.data.id)
      householdAction = 'created'
    }
    if (input.primaryPerson) {
      await patchPerson(
        event,
        token,
        input.primaryPerson,
        {
          household: linkedHousehold,
          household_role: 'head_of_household',
          marital_status: 'married',
        },
        now,
      )
    }
    if (input.secondaryPerson) {
      await patchPerson(
        event,
        token,
        input.secondaryPerson,
        {
          household: linkedHousehold,
          household_role: 'spouse',
          marital_status: 'married',
        },
        now,
      )
    }
  }
  if (input.programme === 'wedding' && input.markMarried === true) {
    for (const personId of [input.primaryPerson, input.secondaryPerson]) {
      if (!personId) continue
      await patchPerson(event, token, personId, { marital_status: 'married' }, now)
    }
  }
  if (
    input.programme === 'funeral' &&
    input.markDeceased === true &&
    input.primaryPerson
  ) {
    await patchPerson(
      event,
      token,
      input.primaryPerson,
      { status: 'deceased', life_status: 'deceased' },
      now,
    )
  }
  return {
    linkedHousehold,
    householdAction,
    primaryPersonRow,
    secondaryPersonRow,
  }
}
