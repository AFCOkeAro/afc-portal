import { incomeFormSchema } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { throwValidation } from '../../../../../utils/portal'

const EDITABLE_KEYS = [
  'source',
  'source_other_label',
  'amount',
  'currency',
  'received_on',
  'reference',
  'notes',
  'transaction_by_name',
] as const

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

/**
 * PATCH /api/organiser/events/:id/income/:incomeId — correct an income
 * receipt from the organiser workspace (Dec 2026): source, label, amount,
 * currency, date, reference, notes and transaction person.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  const incomeId = String(getRouterParam(event, 'incomeId') ?? '')
  if (!id || !incomeId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and income ids are required',
    })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'budget', access.readOnly)

  const existingRes = await organiserFetch<{
    data: Array<Record<string, unknown>>
  }>(event, '/items/event_income', {
    query: {
      filter: { _and: [{ id: { _eq: incomeId } }, { event: { _eq: id } }] },
      fields:
        'id,event,source,source_other_label,amount,currency,received_on,reference,notes,transaction_by_name',
      limit: 1,
    },
  }).catch(() => ({ data: [] }))
  const existing = existingRes.data?.[0]
  if (!existing) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That income record is not on this event',
      data: { code: 'not_found' },
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  if (!EDITABLE_KEYS.some((key) => hasOwn(body, key))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update on this income record',
      data: { code: 'validation_error' },
    })
  }
  const merged: Record<string, unknown> = {
    source: existing.source,
    source_other_label: existing.source_other_label ?? '',
    amount: existing.amount,
    currency: existing.currency,
    received_on: existing.received_on,
    reference: existing.reference ?? '',
    notes: existing.notes ?? '',
    transaction_by_name: existing.transaction_by_name ?? '',
  }
  for (const key of EDITABLE_KEYS) {
    if (!hasOwn(body, key)) continue
    merged[key] = body[key] === null ? '' : body[key]
  }
  if (
    hasOwn(body, 'source') &&
    body.source !== 'other' &&
    !hasOwn(body, 'source_other_label')
  ) {
    merged.source_other_label = ''
  }

  const parsed = incomeFormSchema.safeParse(merged)
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const updated = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/event_income/${incomeId}`,
    {
      method: 'PATCH',
      body: {
        source: form.source,
        source_other_label: form.source_other_label ?? null,
        amount: form.amount,
        currency: form.currency,
        received_on: form.received_on,
        reference: form.reference ?? null,
        notes: form.notes ?? null,
        transaction_by_name: form.transaction_by_name ?? null,
        updated_at: new Date().toISOString(),
      },
    },
  )
  return { data: { ...updated.data, id: String(updated.data?.id ?? incomeId) } }
})
