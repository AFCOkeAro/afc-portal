import { createError } from 'h3'
import { directusFetch } from '../../utils/directus'
import { findKioskCode, normalizeKioskCode } from '../../utils/branch-attendance'

/**
 * GET /api/public/branch-attendance?code=...
 *
 * Exchanges a branch kiosk code for the few facts the public form shows:
 * branch name, the service date/type the code was issued for, and whether a
 * submission already exists. No code, no branch, no data.
 */
export default defineEventHandler(async (event) => {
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

  const token = String(config.directusServerToken ?? '')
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
        service_type: { _eq: row.service_type },
      },
      fields: 'id,total_attendance,status',
      limit: 1,
    },
  })

  return {
    data: {
      branch: { id: branch.data.id, name: branch.data.name, code: branch.data.code },
      service_date: row.service_date,
      service_type: row.service_type,
      submitted: Boolean(existing.data[0] && existing.data[0].status === 'completed'),
      total_attendance: existing.data[0]?.total_attendance ?? null,
      expires_at: row.expires_at,
    },
  }
})
