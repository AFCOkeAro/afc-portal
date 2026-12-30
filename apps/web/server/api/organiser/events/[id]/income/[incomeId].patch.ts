import { incomeFormSchema } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { throwValidation } from '../../../../../utils/portal'
import { hasOwn, mergeEditableRow } from '../../../../../utils/finance-actors'

type FinanceEvent = Parameters<typeof organiserFetch>[0]

const EDITABLE_KEYS = [
  'source',
  'source_other_label',
  'amount',
  'currency',
  'received_on',
  'reference',
  'notes',
  'transaction_by_name',
  'receipt',
] as const
const BLANK_FIELDS = ['source_other_label', 'reference', 'notes', 'transaction_by_name']

function updatePayload(form: Record<string, unknown>): Record<string, unknown> {
  return {
    source: form.source,
    source_other_label: form.source_other_label ?? null,
    amount: form.amount,
    currency: form.currency,
    received_on: form.received_on,
    reference: form.reference ?? null,
    notes: form.notes ?? null,
    transaction_by_name: form.transaction_by_name ?? null,
    receipt: form.receipt ?? null,
    updated_at: new Date().toISOString(),
  }
}

function mergeIncomeForm(
  existing: Record<string, unknown>,
  body: Record<string, unknown>,
): Record<string, unknown> {
  const merged = mergeEditableRow(existing, body, EDITABLE_KEYS, BLANK_FIELDS)
  const clearsLabel =
    hasOwn(body, 'source') &&
    body.source !== 'other' &&
    !hasOwn(body, 'source_other_label')
  if (clearsLabel) merged.source_other_label = ''
  return merged
}

async function loadOrganiserIncome(
  event: FinanceEvent,
  id: string,
  incomeId: string,
): Promise<Record<string, unknown>> {
  const existingRes = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_income',
    {
      query: {
        filter: { _and: [{ id: { _eq: incomeId } }, { event: { _eq: id } }] },
        fields: `id,event,voided_at,${EDITABLE_KEYS.join(',')}`,
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] }))
  const existing = existingRes.data?.[0]
  if (!existing) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That income record is not on this event',
      data: { code: 'not_found' },
    })
  }
  if (existing.voided_at) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That income record has been voided',
      data: { code: 'income_voided' },
    })
  }
  return existing
}

/**
 * PATCH /api/organiser/events/:id/income/:incomeId — correct an income
 * receipt from the organiser workspace: source, label, amount, currency,
 * date, reference, notes and transaction person.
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
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  if (!EDITABLE_KEYS.some((key) => hasOwn(body, key))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update on this income record',
      data: { code: 'validation_error' },
    })
  }
  const existing = await loadOrganiserIncome(event, id, incomeId)
  const parsed = incomeFormSchema.safeParse(mergeIncomeForm(existing, body))
  if (!parsed.success) throwValidation(parsed.error)
  const updated = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/event_income/${incomeId}`,
    { method: 'PATCH', body: updatePayload(parsed.data) },
  )
  return { data: { ...updated.data, id: String(updated.data?.id ?? incomeId) } }
})
