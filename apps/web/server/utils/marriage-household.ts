import type { H3Event } from 'h3'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'
import { upsertHouseholdLink } from './household-links'

/**
 * Auto-create the family household when a marriage case reaches the
 * wedding (or reported) stage. Idempotent: marriage_cases.household records
 * the created household, and a retry reuses it.
 *
 * When a partner was previously a child/relative in another household
 * (e.g. the sister still belongs to her parents' household), that old
 * household is preserved as an additional household_links row now that she
 * is spouse in the new household — the rule allows multiple households only
 * for someone who is head/spouse in their own household.
 */
async function marriageToken(event: H3Event): Promise<string> {
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (serverToken) return serverToken
  return directusAdminToken(event)
}

export async function ensureMarriageHousehold(
  event: H3Event,
  caseRow: Record<string, unknown>,
): Promise<string | null> {
  const caseId = caseRow.id ? String(caseRow.id) : ''
  const brotherId = caseRow.brother_person ? String(caseRow.brother_person) : ''
  const sisterId = caseRow.sister_person ? String(caseRow.sister_person) : ''
  if (!caseId || !brotherId || !sisterId) return null

  const token = await marriageToken(event)
  const peopleRes = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/people',
    {
      accessToken: token,
      query: {
        filter: { id: { _in: [brotherId, sisterId] } },
        fields:
          'id,first_name,last_name,household,household_role,phone,marital_status,marriage_date',
        limit: 2,
      },
    },
  )
  const brother = (peopleRes.data ?? []).find((row) => String(row.id) === brotherId)
  const sister = (peopleRes.data ?? []).find((row) => String(row.id) === sisterId)
  if (!brother || !sister) return null

  let householdId = caseRow.household ? String(caseRow.household) : ''
  if (
    !householdId &&
    brother.household &&
    sister.household &&
    String(brother.household) === String(sister.household)
  ) {
    householdId = String(brother.household)
  }
  if (!householdId) {
    const lastName = String(brother.last_name ?? '').trim() || 'New'
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/households',
      {
        method: 'POST',
        accessToken: token,
        body: {
          name: `${lastName} family`,
          branch: caseRow.branch ?? null,
          zone: caseRow.zone ?? null,
          address: null,
          phone: brother.phone ?? null,
          wedding_date: caseRow.wedding_date ?? null,
          household_head: brotherId,
          primary_contact: brotherId,
          notes: null,
          status: 'active',
        },
      },
    )
    householdId = String(created.data.id)
    await directusFetch(event, `/items/marriage_cases/${caseId}`, {
      method: 'PATCH',
      accessToken: token,
      body: { household: householdId },
    })
  }

  await directusFetch(event, `/items/households/${householdId}`, {
    method: 'PATCH',
    accessToken: token,
    body: {
      household_head: brotherId,
      primary_contact: brotherId,
      ...(caseRow.wedding_date ? { wedding_date: caseRow.wedding_date } : {}),
    },
  })

  const marriageDate = caseRow.wedding_date ? String(caseRow.wedding_date) : null
  const partners: Array<{
    person: Record<string, unknown>
    id: string
    role: 'head_of_household' | 'spouse'
  }> = [
    { person: brother, id: brotherId, role: 'head_of_household' },
    { person: sister, id: sisterId, role: 'spouse' },
  ]
  for (const partner of partners) {
    const oldHousehold = partner.person.household ? String(partner.person.household) : ''
    const oldRole = partner.person.household_role
      ? String(partner.person.household_role)
      : ''
    if (oldHousehold && oldHousehold !== householdId) {
      if (oldRole !== 'head_of_household' && oldRole !== 'spouse') {
        await upsertHouseholdLink(event, {
          person: partner.id,
          household: oldHousehold,
          role: oldRole === 'relative' ? 'relative' : 'child',
        }).catch(() => null)
      }
      const oldHouse = await directusFetch<{
        data: { household_head?: string | null }
      }>(event, `/items/households/${oldHousehold}`, {
        accessToken: token,
        query: { fields: 'household_head' },
      }).catch(() => null)
      if (
        oldHouse?.data?.household_head &&
        String(oldHouse.data.household_head) === partner.id
      ) {
        await directusFetch(event, `/items/households/${oldHousehold}`, {
          method: 'PATCH',
          accessToken: token,
          body: { household_head: null },
        }).catch(() => null)
      }
    }
    await directusFetch(event, `/items/people/${partner.id}`, {
      method: 'PATCH',
      accessToken: token,
      body: {
        household: householdId,
        household_role: partner.role,
        marital_status: 'married',
        ...(marriageDate ? { marriage_date: marriageDate } : {}),
      },
    })
  }
  return householdId
}
