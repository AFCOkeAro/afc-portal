import type { H3Event } from 'h3'
import {
  REQUIRED_PROFILE_FIELDS,
  profileStatusForRow,
  type ProfileStatus,
} from '@afc/shared'
import { directusFetch } from './directus'

/**
 * Compute the profile completeness/verification status for a linked person.
 * Shared by login responses, /api/auth/me and the auth middleware's forced
 * profile-registration redirect.
 */
export async function loadProfileStatusForPerson(
  event: H3Event,
  personId: string | null | undefined,
  accessToken?: string | null,
): Promise<ProfileStatus | null> {
  if (!personId) return null
  const token = accessToken || String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token) return null
  const fields = [
    'id',
    'profile_verified_at',
    ...REQUIRED_PROFILE_FIELDS.map((field) => field.key),
  ].join(',')
  const row = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/people/${encodeURIComponent(personId)}`,
    {
      accessToken: token,
      query: { fields },
    },
  )
    .then((res) => res.data ?? null)
    .catch(() => null)
  if (!row) return null
  return profileStatusForRow(row)
}
