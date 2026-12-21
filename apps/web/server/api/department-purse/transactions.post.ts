import { z } from 'zod'
import { directusFetch } from '../../utils/directus'
import {
  can,
  getPortalScope,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'
import {
  ensureDepartmentFundsEnabled,
  getVisibleDepartment,
  resolveDepartmentApprover,
} from '../../utils/department-purse'
import { notifyTelegramPeople, telegramPortalLink } from '../../utils/telegram-notify'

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

/** POST /api/department-purse/transactions — add/update a Group & Department purse entry. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (!can(scope, 'departments', 'create') && !can(scope, 'departments', 'update')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit Group & Department purse entries',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = await initiativeToken(event)
  try {
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/department_purse_accounts/${form.account}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    const department = accountRes.data
      ? await getVisibleDepartment(
          event,
          scope,
          token,
          String(accountRes.data.department ?? ''),
        )
      : null
    if (!accountRes.data || !department) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That purse account was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    requirePositionalDepartmentModule(scope, department.id, 'purse')
    ensureDepartmentFundsEnabled(department)
    let approverPerson: string | null = null
    if (form.entry_type === 'outflow') {
      if (!form.approver_person) {
        throw createError({
          statusCode: 422,
          statusMessage:
            'Choose the Group/Department Leader or Assistant who must approve this outflow',
          data: {
            code: 'validation_error',
            fields: {
              approver_person:
                'Choose an active leader or assistant with a linked portal login',
            },
          },
        })
      }
      const approver = await resolveDepartmentApprover(
        event,
        token,
        department,
        form.approver_person,
      )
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
      }>(event, `/items/department_purse_transactions/${form.id}`, {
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
      }>(event, `/items/department_purse_accounts/${String(existing.account ?? '')}`, {
        accessToken: token,
        query: { fields: '*' },
      }).catch(() => ({ data: null }))
      const existingDepartment = existingAccountRes.data
        ? await getVisibleDepartment(
            event,
            scope,
            token,
            String(existingAccountRes.data.department ?? ''),
          )
        : null
      if (!existingAccountRes.data || !existingDepartment) {
        throw createError({
          statusCode: 404,
          statusMessage: 'That entry was not found in your scope',
          data: { code: 'not_found' },
        })
      }
      requirePositionalDepartmentModule(scope, existingDepartment.id, 'purse')
      ensureDepartmentFundsEnabled(existingDepartment)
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
        `/items/department_purse_transactions/${form.id}`,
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
            `💼 ${department.name} purse approval needed`,
            `Outflow: ₦${Number(form.amount).toLocaleString('en-NG')} — ${form.category}${form.description ? ` (${form.description})` : ''}`,
            `Open: ${telegramPortalLink(event, `/departments/${department.id}`)}`,
          ].join('\n'),
        ).catch(() => undefined)
      }
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/department_purse_transactions',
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
          `💼 ${department.name} purse approval needed`,
          `Outflow: ₦${Number(form.amount).toLocaleString('en-NG')} — ${form.category}${form.description ? ` (${form.description})` : ''}`,
          `Open: ${telegramPortalLink(event, `/departments/${department.id}`)}`,
        ].join('\n'),
      ).catch(() => undefined)
    }
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_purse', '0211')
  }
})
