import { transferFormSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  requireCan,
  scopeZoneIds,
  throwValidation,
} from '../../utils/portal'
import { writeOfficeAudit } from '../../utils/office'
import { directusFetch } from '../../utils/directus'
import { notifyTelegramScope, telegramPortalLink } from '../../utils/telegram-notify'
import { telegramBotServerToken } from '../../utils/telegram-bot'

/**
 * POST /api/transfers — record a branch transfer (US-E4 AC1).
 *
 * from_branch/to_branch must both sit inside the caller's scope (area staff
 * may name any branches). The create writes the audit row (`transfer_events`
 * `created`); approving the transfer (PATCH status=approved) moves the
 * person's home branch via a person update on the same request -- audited
 * through both trails.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'transfers', 'create')

  const parsed = transferFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  // Outside-area destination (0143): other_branch text with to_branch null.
  // The shared schema still types to_branch as a uuid — accept both shapes
  // and normalise before the scope checks and the write.
  // The schema now carries other_branch (0143); normalise to to_branch=null
  // whenever an outside-area name is present.
  const outsideName = (form.other_branch ?? '').trim()
  if (outsideName !== '') {
    form.to_branch = null
  }
  if (!scope.isArea) {
    for (const branch of [form.from_branch, form.to_branch]) {
      if (branch && !scope.branchIds.includes(branch)) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your scope',
          data: { code: 'branch_out_of_scope' },
        })
      }
    }
  }

  const zones = await scopeZoneIds(event, scope)
  const now = new Date().toISOString()
  const created = await createItem<Record<string, unknown>>(event, scope, 'transfers', {
    person: form.person,
    from_branch: form.from_branch,
    to_branch: (form.to_branch ?? null) as string | null,
    other_branch: outsideName !== '' ? outsideName : null,
    zone: zones[0] ?? null,
    transfer_type: form.transfer_type ?? 'domestic',
    destination_country: form.destination_country ?? null,
    reason: form.reason ?? null,
    request_date: now.slice(0, 10),
    effective_date: form.effective_date ?? null,
    status: 'requested',
    requested_by: scope.session.user.id,
    approved_by: null,
    notes: form.notes ?? null,
    created_at: now,
    updated_at: now,
  })

  await writeOfficeAudit(event, scope, 'transfer_events', {
    transfer: String(created.id),
    event_type: 'created',
    detail: `Transfer requested: ${form.from_branch} → ${form.to_branch ?? outsideName}`,
    actor_user: scope.session.user.id,
    created_at: now,
  })

  void (async () => {
    try {
      const token = await telegramBotServerToken(event)
      if (!token) return
      const person = await directusFetch<{
        data: { first_name?: string | null; last_name?: string | null } | null
      }>(event, `/items/people/${form.person}`, {
        accessToken: token,
        query: { fields: 'first_name,last_name' },
      }).then((res) => res.data)
      const personName =
        [person?.first_name, person?.last_name].filter(Boolean).join(' ').trim() ||
        'A member'
      const branchIds = [form.from_branch, form.to_branch ?? null]
      const branchName = async (id: string | null | undefined) => {
        if (!id) return form.other_branch || 'Outside area'
        const row = await directusFetch<{ data: { name?: string | null } | null }>(
          event,
          `/items/branches/${id}`,
          { accessToken: token, query: { fields: 'name' } },
        ).catch(() => ({ data: null }))
        return row.data?.name ?? 'Branch'
      }
      const [fromName, toName] = await Promise.all([
        branchName(form.from_branch),
        branchName(form.to_branch),
      ])
      await notifyTelegramScope(event, {
        branchIds,
        text: [
          '🔄 New transfer request — awaiting approval',
          `Member: ${personName}`,
          `From: ${fromName}`,
          `To: ${toName}`,
          `Open: ${telegramPortalLink(event, '/transfers')}`,
        ].join('\n'),
      })
    } catch {
      // Notifications are best-effort.
    }
  })().catch(() => undefined)

  return { data: { ...created, id: String(created.id) } }
})
