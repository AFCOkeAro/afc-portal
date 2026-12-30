import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'

/**
 * Event-finance actor names (Dec 2026).
 *
 * `recorded_by` is the signed-in Directus user who entered a row. The
 * `transaction_by_name` column records the person who actually did the
 * transaction (usually the recorder, but editable when someone else paid or
 * received the money). These helpers resolve the signed-in user's display
 * name for the automatic fallback and enrich old rows that predate the
 * column with their submitter's resolved name.
 */

export interface FinanceActorUser {
  firstName?: string | null
  email?: string | null
}

export function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

/** Merge an existing row with a partial PATCH body for full-schema
 *  validation. Fields listed in blankFields normalise null/undefined to ''
 *  so optionalText() accepts them; nullable ids stay null. */
export function mergeEditableRow(
  existing: Record<string, unknown>,
  body: Record<string, unknown>,
  fields: readonly string[],
  blankFields: readonly string[] = [],
): Record<string, unknown> {
  const merged: Record<string, unknown> = {}
  for (const field of fields) {
    const current = existing[field]
    merged[field] = blankFields.includes(field) ? (current ?? '') : current
  }
  for (const field of fields) {
    if (!hasOwn(body, field)) continue
    const incoming = body[field]
    merged[field] = blankFields.includes(field) && incoming === null ? '' : incoming
  }
  return merged
}

export function assignParsedFields(
  body: Record<string, unknown>,
  data: Record<string, unknown>,
  patch: Record<string, unknown>,
  fields: readonly string[],
  nullableFields: readonly string[] = [],
): void {
  for (const field of fields) {
    if (!hasOwn(body, field)) continue
    const value = data[field]
    patch[field] = nullableFields.includes(field) ? (value ?? null) : value
  }
}

export function financeActorFallbackName(user?: FinanceActorUser | null): string | null {
  if (!user) return null
  const first = String(user.firstName ?? '').trim()
  if (first) return first
  const email = String(user.email ?? '').trim()
  if (!email) return null
  const local = email.split('@')[0] ?? ''
  if (!local) return null
  return local.replace(/[._-]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

function nameFromUser(row: {
  first_name?: string | null
  last_name?: string | null
  email?: string | null
}): string | null {
  const full = `${row.first_name ?? ''} ${row.last_name ?? ''}`.trim()
  if (full) return full
  const email = String(row.email ?? '').trim()
  if (!email) return null
  return financeActorFallbackName({ email })
}

/** Resolve the signed-in user's full name; falls back to the session user. */
export async function resolveFinanceActorName(
  event: H3Event,
  userId: string,
  user?: FinanceActorUser | null,
  token?: string,
): Promise<string | null> {
  const fallback = financeActorFallbackName(user)
  try {
    const accessToken = token || (await directusAdminToken(event))
    const res = await directusFetch<{
      data: {
        first_name?: string | null
        last_name?: string | null
        email?: string | null
      }
    }>(event, `/users/${encodeURIComponent(userId)}`, {
      accessToken,
      query: { fields: 'first_name,last_name,email' },
    })
    return nameFromUser(res.data ?? {}) ?? fallback
  } catch {
    return fallback
  }
}

/** Resolve recorded_by display names onto finance rows (best-effort). */
export async function attachFinanceActorNames<T extends Record<string, unknown>>(
  event: H3Event,
  rows: T[],
  token?: string,
): Promise<T[]> {
  const ids = [
    ...new Set(
      rows
        .map((row) => row.recorded_by)
        .filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        ),
    ),
  ]
  if (ids.length === 0) return rows
  try {
    const accessToken = token || (await directusAdminToken(event))
    const users = await directusFetch<{
      data: Array<{
        id: string
        first_name?: string | null
        last_name?: string | null
        email?: string | null
      }>
    }>(event, '/users', {
      accessToken,
      query: {
        filter: { id: { _in: ids } },
        fields: 'id,first_name,last_name,email',
        limit: ids.length,
      },
    })
    const names = new Map<string, string>()
    for (const user of users.data ?? []) {
      const name = nameFromUser(user)
      if (name) names.set(String(user.id), name)
    }
    for (const row of rows) {
      const key = row.recorded_by
      const target = row as Record<string, unknown>
      target.recorded_by_name =
        typeof key === 'string' && key.length > 0 ? (names.get(key) ?? null) : null
    }
  } catch {
    for (const row of rows) {
      const target = row as Record<string, unknown>
      if (!('recorded_by_name' in target)) target.recorded_by_name = null
    }
  }
  return rows
}
