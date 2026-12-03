import type { H3Event } from 'h3'
import { directusFetch } from './directus'

/**
 * Send one branch-attendance kiosk message on WhatsApp.
 *
 * Business-initiated WhatsApp needs an approved template. The local
 * `branch_attendance_wa` row is seeded `pending_provider`; until Meta approves
 * it this returns `template_pending` and the caller falls back to showing the
 * link so a staff member can forward it. No token or phone number is logged.
 */
export interface AttendanceSendResult {
  sent: boolean
  reason: string
  providerReference?: string | null
}

function formatServiceDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export async function sendBranchAttendanceWhatsapp(
  event: H3Event,
  input: {
    branchId: string
    code: string
    serviceDate: string
    link: string
  },
): Promise<AttendanceSendResult> {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  const token = String(config.whatsappToken ?? '')
  const phoneNumberId = String(config.whatsappPhoneNumberId ?? '')
  const apiVersion = String(config.whatsappApiVersion ?? '21.0').includes('.')
    ? String(config.whatsappApiVersion)
    : `${String(config.whatsappApiVersion ?? '21.0')}.0`
  const lang = String(config.whatsappTemplateLang ?? 'en_US')
  if (!serverToken) return { sent: false, reason: 'store_unavailable' }
  if (!token || !phoneNumberId) return { sent: false, reason: 'whatsapp_not_configured' }

  const template = await directusFetch<{
    data: Array<{
      approval_status: string
      provider_template_id: string | null
      active: boolean
    }>
  }>(event, '/items/message_templates', {
    accessToken: serverToken,
    query: {
      filter: { key: { _eq: 'branch_attendance_wa' }, channel: { _eq: 'whatsapp' } },
      fields: 'approval_status,provider_template_id,active',
      limit: 1,
    },
  }).then((response) => response.data[0] ?? null)

  if (
    !template ||
    template.approval_status !== 'approved' ||
    !template.provider_template_id ||
    !template.active
  ) {
    return { sent: false, reason: 'template_pending' }
  }

  const branch = await directusFetch<{
    data: { id: string; name: string; pastor: string | null }
  }>(event, `/items/branches/${input.branchId}`, {
    accessToken: serverToken,
    query: { fields: 'id,name,pastor' },
  }).then((response) => response.data)

  let pastorName = 'Pastor'
  let phone = ''
  if (branch.pastor) {
    const person = await directusFetch<{
      data: { first_name: string; phone: string | null } | null
    }>(event, `/items/people/${branch.pastor}`, {
      accessToken: serverToken,
      query: { fields: 'first_name,phone' },
    }).then((response) => response.data)
    if (person) {
      pastorName = person.first_name || pastorName
      phone = String(person.phone ?? '')
    }
  }
  const digits = phone.replace(/\D/g, '')
  if (!digits) return { sent: false, reason: 'no_pastor_phone' }
  const to =
    digits.length === 11 && digits.startsWith('0') ? `234${digits.slice(1)}` : digits

  const payload = {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: template.provider_template_id,
      language: { code: lang },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: pastorName },
            { type: 'text', text: branch.name },
            { type: 'text', text: formatServiceDate(input.serviceDate) },
            { type: 'text', text: input.link },
            { type: 'text', text: input.code },
          ],
        },
      ],
    },
  }

  const response = await fetch(
    `https://graph.facebook.com/v${apiVersion}/${phoneNumberId}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
  ).catch(() => null)
  if (!response) return { sent: false, reason: 'whatsapp_unreachable' }
  const body = (await response.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>
    error?: { message?: string }
  }
  if (!response.ok) {
    return {
      sent: false,
      reason: `provider_error_${response.status}`,
      providerReference: body.error?.message?.slice(0, 120) ?? null,
    }
  }
  return {
    sent: true,
    reason: 'sent',
    providerReference: body.messages?.[0]?.id ?? null,
  }
}
