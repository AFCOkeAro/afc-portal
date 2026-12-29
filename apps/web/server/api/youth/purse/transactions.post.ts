import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import {
  loadPurseEntities,
  loadPurseScopeContext,
  purseAccountInScope,
  resolvePurseApprover,
} from '../../../utils/youth-purse'
import { notifyTelegramPeople, telegramPortalLink } from '../../../utils/telegram-notify'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))

const schema = z.object({
  id: z.string().uuid().optional(),
  account: z.string().uuid('Choose a purse account'),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entry_type: z.enum(['inflow', 'outflow']),
  category: z.string().trim().min(1).max(60).default('other'),
  description: optional(500),
  amount: z.coerce.number().positive('Amount must be more than zero').max(999999999),
  reference: optional(120),
  receipt_file: z
    .string()
    .uuid()
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  receipt_name: optional(255),
  approver_person: z
    .union([z.string().uuid(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
})

/** POST /api/youth/purse/transactions — add/update a Youth Purse inflow or outflow. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit Youth Purse entries',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = await initiativeToken(event)
  try {
    const { allowedBranchIds, allowedZoneIds, allowedAreaIds } = await loadPurseEntities(
      event,
      scope,
      token,
    )
    const sets = { allowedBranchIds, allowedZoneIds, allowedAreaIds }
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/youth_purse_accounts/${form.account}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    if (!accountRes.data || !purseAccountInScope(accountRes.data, sets)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That purse account was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    let approverPerson: string | null = null
    if (form.entry_type === 'outflow') {
      if (!form.approver_person) {
        throw createError({
          statusCode: 422,
          statusMessage:
            'Choose the Youth Leader or Youth Head who must approve this outflow',
          data: {
            code: 'validation_error',
            fields: {
              approver_person:
                'Choose an active Youth Leader or Youth Head with a linked portal login',
            },
          },
        })
      }
      const ctx = await loadPurseScopeContext(event, token, accountRes.data)
      const approver = await resolvePurseApprover(event, token, ctx, form.approver_person)
      approverPerson = approver.person
    }
    const now = new Date().toISOString()
    const body: Record<string, unknown> = {
      account: form.account,
      entry_date: form.entry_date,
      entry_type: form.entry_type,
      category: form.category,
      description: form.description,
      amount: form.amount,
      reference: form.reference,
      receipt_file: form.receipt_file,
      receipt_name: form.receipt_name,
      approver_person: approverPerson,
      updated_at: now,
    }
    if (form.id) {
      const existingRes = await directusFetch<{
        data: Record<string, unknown> | null
      }>(event, `/items/youth_purse_transactions/${form.id}`, {
        accessToken: token,
        query: { fields: '*' },
      }).catch(() => ({ data: null }))
      const existing = existingRes.data
      if (!existing) {
        throw createError({
          statusCode: 404,
          statusMessage: 'That entry was not found',
          data: { code: 'not_found' },
        })
      }
      const existingAccountRes = await directusFetch<{
        data: Record<string, unknown> | null
      }>(event, `/items/youth_purse_accounts/${String(existing.account ?? '')}`, {
        accessToken: token,
        query: { fields: '*' },
      }).catch(() => ({ data: null }))
      if (
        !existingAccountRes.data ||
        !purseAccountInScope(existingAccountRes.data, sets)
      ) {
        throw createError({
          statusCode: 404,
          statusMessage: 'That entry was not found in your scope',
          data: { code: 'not_found' },
        })
      }
      const materialChanged =
        String(existing.entry_type ?? '') !== form.entry_type ||
        String(existing.account ?? '') !== form.account ||
        Number(existing.amount ?? 0) !== Number(form.amount) ||
        String(existing.entry_date ?? '').slice(0, 10) !== form.entry_date ||
        String(existing.category ?? '') !== form.category ||
        String(existing.description ?? '') !== String(form.description ?? '') ||
        String(existing.reference ?? '') !== String(form.reference ?? '') ||
        String(existing.receipt_file ?? '') !== String(form.receipt_file ?? '') ||
        String(existing.approver_person ?? '') !== String(approverPerson ?? '')
      if (
        form.entry_type === 'outflow' &&
        materialChanged &&
        String(existing.approval_status ?? 'pending') !== 'pending'
      ) {
        body.approval_status = 'pending'
        body.approved_by = null
        body.approved_by_name = null
        body.approved_at = null
        body.disbursed_by = null
        body.disbursed_by_name = null
        body.disbursed_at = null
      }
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_purse_transactions/${form.id}`,
        { method: 'PATCH', accessToken: token, body },
      )
      if (
        form.entry_type === 'outflow' &&
        approverPerson &&
        String(body.approval_status ?? 'pending') === 'pending'
      ) {
        void notifyTelegramPeople(
          event,
          [approverPerson],
          [
            '💼 Youth Purse approval needed',
            `Outflow: ₦${Number(form.amount).toLocaleString('en-NG')} — ${form.category}${form.description ? ` (${form.description})` : ''}`,
            `Open: ${telegramPortalLink(event, '/youth/purse')}`,
          ].join('\n'),
        ).catch(() => undefined)
      }
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/youth_purse_transactions',
      {
        method: 'POST',
        accessToken: token,
        body: { ...body, recorded_by: scope.session.user.id, created_at: now },
      },
    )
    if (form.entry_type === 'outflow' && approverPerson) {
      void notifyTelegramPeople(
        event,
        [approverPerson],
        [
          '💼 Youth Purse approval needed',
          `Outflow: ₦${Number(form.amount).toLocaleString('en-NG')} — ${form.category}${form.description ? ` (${form.description})` : ''}`,
          `Open: ${telegramPortalLink(event, '/youth/purse')}`,
        ].join('\n'),
      ).catch(() => undefined)
    }
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_purse', '0198')
  }
})
