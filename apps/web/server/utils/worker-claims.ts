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
): Promise<ClaimPersonRow[]> {
  try {
    const key = normalizeSurname(surname)
    const dob = String(dateOfBirth ?? '').slice(0, 10)
    if (!key || !dob || !serverToken) return []
    const fragment = key.replace(/[^a-z]/g, '').slice(0, 4) || key.slice(0, 2)
    const response = await directusFetch<{ data: ClaimPersonRow[] }>(
      event,
      '/items/people',
      {
        accessToken: serverToken,
        query: {
          filter: {
            date_of_birth: { _eq: dob },
            last_name: { _icontains: fragment },
            status: { _eq: 'active' },
          },
          fields: 'id,first_name,last_name,date_of_birth,photo_file,branch',
          limit: 25,
        },
      },
    ).catch(() => null)
    return exactClaimMatches(response?.data ?? [], surname, dateOfBirth)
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

export const WORKER_HEADSHOT_MAX_BYTES = 5 * 1024 * 1024
export const WORKER_HEADSHOT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
