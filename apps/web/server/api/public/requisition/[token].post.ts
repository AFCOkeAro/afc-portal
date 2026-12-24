import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { adminFetch } from '../../../utils/finance-templates'
import { verifyAttendancePin } from '../../../utils/attendance-weekly'
import { notifyBranchSubmission } from '../../../utils/telegram-notify'

const itemSchema = z.object({
  description: z.string().trim().min(1).max(300),
  quantity: z.coerce.number().min(0).default(1),
  unit_cost: z.coerce.number().min(0).default(0),
  amount: z.coerce.number().min(0).optional(),
})
const schema = z.object({
  passcode: z.string().trim().min(1).max(80),
  submit: z.boolean().optional().default(false),
  requester_name: z.string().trim().max(160).optional(),
  requester_phone: z.string().trim().max(80).optional(),
  requester_email: z.string().trim().max(160).optional(),
  department: z.string().trim().max(160).optional(),
  purpose: z.string().trim().max(1000).optional(),
  items: z.array(itemSchema).max(100).optional(),
  account_name: z.string().trim().max(200).optional(),
  account_number: z.string().trim().max(80).optional(),
  bank_name: z.string().trim().max(160).optional(),
})

export default defineEventHandler(async (event) => {
  const token = String(getRouterParam(event, 'token') ?? '')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 422,
      statusMessage: parsed.error.issues[0]?.message ?? 'Check the form values',
      data: { code: 'validation_error' },
    })
  }
  const form = parsed.data
  const links = await adminFetch<{
    data: Array<{ branch: string; passcode_hash: string }>
  }>(event, '/items/finance_requisition_links', {
    query: {
      filter: { token: { _eq: token } },
      fields: 'branch,passcode_hash',
      limit: 1,
    },
  })
  const link = links.data[0]
  if (!link || !verifyAttendancePin(form.passcode, link.passcode_hash)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'The branch requisition passcode is not correct',
      data: { code: 'requisition_passcode_invalid' },
    })
  }
  const branch = await adminFetch<{ data: { id: string; name: string } | null }>(
    event,
    `/items/branches/${link.branch}`,
    { query: { fields: 'id,name' } },
  ).then((res) => res.data)
  if (!branch) throw createError({ statusCode: 404, statusMessage: 'Branch not found' })
  if (!form.submit) {
    return { data: { verified: true, branch_id: branch.id, branch_name: branch.name } }
  }
  const items = (form.items ?? []).map((item) => ({
    description: item.description,
    quantity: item.quantity,
    unit_cost: item.unit_cost,
    amount:
      item.amount !== undefined
        ? Number(item.amount)
        : Math.round(item.quantity * item.unit_cost * 100) / 100,
  }))
  if (
    items.length === 0 ||
    !form.requester_name ||
    !form.account_name ||
    !form.account_number ||
    !form.bank_name
  ) {
    throw createError({
      statusCode: 422,
      statusMessage:
        'Requester name, at least one item and account name, account number and bank are required',
      data: { code: 'requisition_incomplete' },
    })
  }
  const total = Math.round(items.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
  const now = new Date().toISOString()
  const created = await adminFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/finance_requisitions',
    {
      method: 'POST',
      body: {
        branch: branch.id,
        requester_name: form.requester_name,
        requester_phone: form.requester_phone || null,
        requester_email: form.requester_email || null,
        department: form.department || null,
        purpose: form.purpose || null,
        items,
        total_amount: total,
        account_name: form.account_name,
        account_number: form.account_number,
        bank_name: form.bank_name,
        status: 'pending_pastor',
        created_at: now,
        updated_at: now,
      },
    },
  )
  await notifyBranchSubmission(event, {
    branchId: branch.id,
    title: 'New funds requisition',
    lines: [
      `Requester: ${form.requester_name}`,
      `Items: ${items.length}`,
      `Total: N${total.toLocaleString('en-NG')}`,
      form.purpose ? `Purpose: ${form.purpose}` : '',
    ].filter(Boolean),
    path: '/finance?tab=requisitions',
  }).catch(() => 0)
  return {
    data: {
      id: String(created.data.id),
      reference: randomBytes(3).toString('hex').toUpperCase(),
      total,
      status: 'pending_pastor',
    },
  }
})
