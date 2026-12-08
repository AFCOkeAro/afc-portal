import { createError } from 'h3'
import { directusFetch } from '../../utils/directus'
import { findKioskCode, normalizeKioskCode } from '../../utils/branch-attendance'
import { checkPublicRateLimit, resolveRateLimitKey } from '../../utils/public-rate-limit'

/**
 * GET /api/public/branch-attendance?code=...
 *
 * Exchanges a branch kiosk code for the few facts the public form shows:
 * branch name, the service date/type the code was issued for, and whether a
 * submission already exists. No code, no branch, no data.
 *
 * RATE LIMIT (AFC-1429). This route is an unauthenticated oracle that
 * distinguishes `kiosk_code_required` / `kiosk_code_invalid` / branch facts,
 * and the code it tests is ~50 bits — strong, but only if guessing is not
 * free. The shared limiter with its own `kiosk:` prefix throttles each
 * source to 30 lookups/min (stricter than the register edge; a kiosk tablet
 * needs one lookup per code entry, not a scan). The limiter degrades open
 * past its 10k-bucket bound — that bound protects the process from a
 * key-spray, it is not a second limit, and the module header documents the
 * residual honestly.
 */
export default defineEventHandler(async (event) => {
  const verdict = checkPublicRateLimit(
    resolveRateLimitKey(
      event.node.req.headers as Record<string, string | string[] | undefined>,
      event.node.req.socket?.remoteAddress,
      'kiosk',
    ),
    Date.now(),
    { maxRequests: 30 },
  )
  if (!verdict.allowed) {
    setResponseHeader(
      event,
      'retry-after',
      Math.max(1, Math.ceil(verdict.retryAfterMs / 1000)),
    )
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many kiosk requests. Try again shortly.',
      data: { code: 'kiosk_rate_limited', retryAfterMs: verdict.retryAfterMs },
    })
  }

  const config = useRuntimeConfig(event)
  const raw = getQuery(event).code
  const code = normalizeKioskCode(raw)
  if (!code) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter the secret code from the WhatsApp message',
      data: { code: 'kiosk_code_required' },
    })
  }
  const row = await findKioskCode(event, code)
  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That code is not valid or has expired',
      data: { code: 'kiosk_code_invalid' },
    })
  }

  const token = await directusAdminToken(event)
  const branch = await directusFetch<{
    data: { id: string; name: string; code: string; pastor: string | null }
  }>(event, `/items/branches/${row.branch}`, {
    accessToken: token,
    query: { fields: 'id,name,code,pastor' },
  })

  const existing = await directusFetch<{
    data: Array<{ id: string; total_attendance: number | null; status: string }>
  }>(event, '/items/sunday_services', {
    accessToken: token,
    query: {
      filter: {
        branch: { _eq: row.branch },
        service_date: { _eq: row.service_date },
        service_type: { _eq: row.service_kind },
      },
      fields: 'id,total_attendance,status',
      limit: 1,
    },
  })

  return {
    data: {
      branch: { id: branch.data.id, name: branch.data.name, code: branch.data.code },
      service_date: row.service_date,
      service_type: row.service_kind,
      submitted: Boolean(existing.data[0] && existing.data[0].status === 'completed'),
      total_attendance: existing.data[0]?.total_attendance ?? null,
      expires_at: row.expires_at,
    },
  }
})
