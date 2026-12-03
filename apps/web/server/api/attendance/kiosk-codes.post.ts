import { createError } from 'h3'
import { directusFetch } from '../../utils/directus'
import {
  generateKioskCode,
  hashKioskCode,
  kioskLink,
} from '../../utils/branch-attendance'
import { sendBranchAttendanceWhatsapp } from '../../utils/branch-attendance-send'
import { getPortalScope, requireCan, resolveBranch } from '../../utils/portal'

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/**
 * POST /api/attendance/kiosk-codes
 *
 * Branch staff mint a code for one Sunday or special service and can push it
 * to the pastor's WhatsApp in the same request. This is the manual path;
 * the Sunday/Monday reminder job calls the same table directly.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_services', 'create')

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const branchId = resolveBranch(scope, String(body.branch ?? '').trim() || null)
  if (!branchId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a branch for this kiosk code',
      data: { code: 'validation_error', fields: { branch: 'Choose a branch' } },
    })
  }
  const serviceDate = String(body.service_date ?? '').trim()
  if (!DATE_RE.test(serviceDate)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose the service date (YYYY-MM-DD)',
      data: { code: 'validation_error', fields: { service_date: 'Use YYYY-MM-DD' } },
    })
  }
  const parsedDate = new Date(`${serviceDate}T00:00:00Z`)
  if (Number.isNaN(parsedDate.getTime())) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That is not a calendar date',
      data: { code: 'validation_error', fields: { service_date: 'Not a calendar date' } },
    })
  }
  const serviceType = String(body.service_type ?? 'sunday')
  if (!['sunday', 'special'].includes(serviceType)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose Sunday or Special service',
      data: {
        code: 'validation_error',
        fields: { service_type: 'Invalid service type' },
      },
    })
  }
  if (serviceType === 'sunday' && parsedDate.getUTCDay() !== 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A Sunday attendance code must fall on a Sunday',
      data: { code: 'validation_error', fields: { service_date: 'Not a Sunday' } },
    })
  }

  const code = generateKioskCode()
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  const link = kioskLink(String(config.public?.siteUrl ?? ''), code)

  const created = await directusFetch<{
    data: { id: string; branch: string; service_date: string; service_type: string }
  }>(event, '/items/branch_attendance_codes', {
    method: 'POST',
    accessToken: serverToken,
    body: {
      branch: branchId,
      code_hash: hashKioskCode(code),
      purpose: 'manual',
      service_date: serviceDate,
      expires_at: expiresAt,
      created_by: scope.session.user.id,
    },
  })

  const shouldSend = body.send !== false
  let send: Awaited<ReturnType<typeof sendBranchAttendanceWhatsapp>> | null = null
  if (shouldSend) {
    send = await sendBranchAttendanceWhatsapp(event, {
      branchId,
      code,
      serviceDate,
      link,
    })
    if (send.sent) {
      await directusFetch(event, `/items/branch_attendance_codes/${created.data.id}`, {
        method: 'PATCH',
        accessToken: serverToken,
        body: { sent_at: new Date().toISOString() },
      }).catch(() => undefined)
    }
  }

  return {
    data: {
      id: created.data.id,
      code,
      link,
      branch: branchId,
      service_date: serviceDate,
      service_type: serviceType,
      expires_at: expiresAt,
      send,
    },
  }
})
