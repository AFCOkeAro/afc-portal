import { directusFetch } from './directus'

/**
 * Worker profile claim matching (board directive 2026-12-05).
 *
 * Proof is surname + date of birth plus manual approval: no OTP channel is
 * universal (no SMS, not every worker has email, not every phone is on
 * WhatsApp). The headshot is part of the claim and may be attached at claim
 * time or added later; a plain background is advised so it can be stripped
 * to the portrait alone.
 */

export interface ClaimPersonRow {
  id: string
  first_name: string | null
  last_name: string | null
  date_of_birth: string | null
  photo_file: string | null
  branch: string | null
}

/**
 * Normalise a surname for comparison: trimmed, lowercased, collapsed
 * whitespace. Punctuation that belongs to names (O'Neil, Alabi-Ade) is
 * kept; everything else is dropped so "O' Brien" and "o'brien" still meet.
 */
export function normalizeSurname(value: string | null | undefined): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z '-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Exact-match filter over candidate people rows: same normalised surname
 * AND same date of birth. The store query narrows by DOB + a loose name
 * fragment; this pins the exact pass in code so near-misses never link.
 */
export function exactClaimMatches(
  rows: readonly ClaimPersonRow[],
  surname: string,
  dateOfBirth: string,
): ClaimPersonRow[] {
  const key = normalizeSurname(surname)
  const dob = String(dateOfBirth ?? '').slice(0, 10)
  if (!key || !dob) return []
  return rows.filter(
    (row) =>
      normalizeSurname(row.last_name) === key &&
      String(row.date_of_birth ?? '').slice(0, 10) === dob,
  )
}

/**
 * Tolerant surname match for review candidates (not auto-linking): the
 * public claim form asks for a surname, and many workers type their full
 * name there ("Omopariola Emmanuel Seun"). Match the person's surname when
 * it is one of the claim's name tokens; exact-surname matches still pass.
 */
function candidateSurnameMatches(personLast: unknown, claimSurname: string): boolean {
  const last = normalizeSurname(String(personLast ?? ''))
  const claim = normalizeSurname(claimSurname)
  if (!last || !claim) return false
  if (last === claim) return true
  const claimTokens = claim.split(/[\s-]+/).filter(Boolean)
  const lastTokens = last.split(/[\s-]+/).filter(Boolean)
  if (claimTokens.includes(last)) return true
  return lastTokens.length > 0 && lastTokens.every((token) => claimTokens.includes(token))
}

/**
 * Candidate lookup with the server token (public claimants have no token
 * of their own). DOB narrows first, then a loose surname fragment, then the
 * exact pass in code. Best-effort: a store failure yields no candidates,
 * never a throw — the claim still lands for manual review.
 */
export async function findClaimCandidates(
  event: Parameters<typeof directusFetch>[0],
  serverToken: string,
  surname: string,
  dateOfBirth: string,
  email?: string | null,
): Promise<ClaimPersonRow[]> {
  try {
    const key = normalizeSurname(surname)
    const dob = String(dateOfBirth ?? '').slice(0, 10)
    const claimEmail = String(email ?? '')
      .trim()
      .toLowerCase()
    if ((!key || !dob) && !claimEmail) return []
    if (!serverToken) return []
    const fragment = key.replace(/[^a-z]/g, '').slice(0, 4) || key.slice(0, 2)
    const clauses: Array<Record<string, unknown>> = []
    if (key) {
      clauses.push({
        date_of_birth: { _eq: dob },
        last_name: { _icontains: fragment },
        status: { _eq: 'active' },
      })
    }
    if (claimEmail) {
      clauses.push({ email: { _icontains: claimEmail }, status: { _eq: 'active' } })
    }
    const response = await directusFetch<{
      data: Array<ClaimPersonRow & { email?: string | null }>
    }>(event, '/items/people', {
      accessToken: serverToken,
      query: {
        filter: clauses.length === 1 ? clauses[0] : { _or: clauses },
        fields: 'id,first_name,last_name,date_of_birth,photo_file,branch,email',
        limit: 25,
      },
    }).catch(() => null)
    return (response?.data ?? []).filter((row) => {
      const emailHit =
        claimEmail !== '' &&
        String(row.email ?? '')
          .trim()
          .toLowerCase() === claimEmail
      const surnameHit =
        key !== '' &&
        String(row.date_of_birth ?? '').slice(0, 10) === dob &&
        candidateSurnameMatches(row.last_name, surname)
      return emailHit || surnameHit
    })
  } catch {
    return []
  }
}

/** Display name for review lists. */
export function claimPersonName(
  row: Pick<ClaimPersonRow, 'first_name' | 'last_name'>,
): string {
  return `${row.first_name ?? ''} ${row.last_name ?? ''}`.trim() || 'Unnamed'
}

/**
 * Claim reuse decision (a worker's data must never queue twice).
 *
 * - A non-rejected claim already on file for the person wins: return it so
 *   the submitter sees the live state instead of filing a duplicate.
 * - A person already linked to a login never re-queues: point them at
 *   sign-in / password reset instead of creating another pending row.
 * - Otherwise the claim proceeds.
 */
export type ClaimReuse =
  | { action: 'duplicate'; claimId: string; status: string }
  | { action: 'already_linked' }
  | { action: 'proceed' }

export function decideClaimReuse(input: {
  existingClaim: { id: string; status: string } | null
  linkedUser: boolean
}): ClaimReuse {
  if (input.existingClaim) {
    return {
      action: 'duplicate',
      claimId: String(input.existingClaim.id),
      status: String(input.existingClaim.status),
    }
  }
  if (input.linkedUser) return { action: 'already_linked' }
  return { action: 'proceed' }
}

export const WORKER_HEADSHOT_MAX_BYTES = 5 * 1024 * 1024
export const WORKER_HEADSHOT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
