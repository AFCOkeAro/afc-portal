import { z } from 'zod'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { enqueueBadgePrintJob } from '../../../../utils/event-badge-print'
import { requireTelegramScannerEvent } from '../../../../utils/telegram-badge-scanner'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'
import { throwStoreUnavailable, throwValidation } from '../../../../utils/portal'

const schema = z.object({
  event: z.string().uuid(),
  registration_id: z.string().uuid(),
})

interface RegistrationRow {
  id: string
  event?: string | null
  ticket_code?: string | null
  registrant_first_name?: string | null
  registrant_last_name?: string | null
  registration_status?: string | null
  participant_category?: string | null
  branch?: string | null
  team?: string | null
}

/**
 * POST /api/telegram/mini/badge-scanner/reprint — queue a reprint for an
 * attendee from the Telegram scanner result. Writable registration
 * collaborators and authorized staff scanners only.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canScanBadges) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot reprint badges for check-in',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event).catch(() => ({})))
  if (!parsed.success) throwValidation(parsed.error)

  const token = await directusAdminToken(event)
  await requireTelegramScannerEvent(event, token, access, parsed.data.event)
  const registration = await directusFetch<{ data: RegistrationRow | null }>(
    event,
    `/items/event_registrations/${parsed.data.registration_id}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,event,ticket_code,registrant_first_name,registrant_last_name,registration_status,participant_category,branch,team',
      },
    },
  )
    .then((res) => res.data)
    .catch(() => null)
  if (!registration || String(registration.event ?? '') !== parsed.data.event) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That registration is not on this event',
      data: { code: 'not_found' },
    })
  }
  try {
    const result = await enqueueBadgePrintJob(event, token, {
      eventId: parsed.data.event,
      registration,
      reprint: true,
      source: 'reprint',
      requestedBy: access.userId,
    })
    return {
      data: {
        ...result.data,
        registration_id: String(registration.id),
        attendee_name:
          `${String(registration.registrant_first_name ?? '').trim()} ${String(
            registration.registrant_last_name ?? '',
          ).trim()}`.trim() || String(registration.ticket_code ?? ''),
        queued: !result.meta.duplicate,
        duplicate: result.meta.duplicate,
        message: result.meta.duplicate
          ? `Badge already ${String(result.data.status ?? 'queued')} in the print queue.`
          : 'Badge queued for reprint.',
      },
      meta: result.meta,
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_jobs', '0189')
  }
})
