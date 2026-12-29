import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { can, getPortalScope, requireCan, throwValidation } from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import { adminFetch } from '../../../utils/finance-templates'
import { hashAttendancePin } from '../../../utils/attendance-weekly'

const schema = z.object({
  branch: z.string().uuid(),
  action: z.enum(['ensure', 'reset']).default('ensure'),
})

/** POST /api/finance/requisition-links — create/reset a branch requisition link passcode. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertBudgetScopeTarget(scope, 'branch', form.branch, [])
  const branch = await adminFetch<{
    data: { id: string; name: string; pastor?: string | null } | null
  }>(event, `/items/branches/${form.branch}`, {
    query: { fields: 'id,name,pastor' },
  }).then((res) => res.data)
  if (!branch) throw createError({ statusCode: 404, statusMessage: 'Branch not found' })
  const personId = scope.session.user.personId
  const isPastor = Boolean(
    branch.pastor && personId && String(branch.pastor) === personId,
  )
  const isTreasurer = Boolean(scope.positionalAccess?.treasurerRoles?.length)
  const canManage =
    scope.isArea ||
    scope.roles.includes('branch_admin') ||
    scope.roles.includes('super_admin') ||
    isTreasurer ||
    isPastor ||
    can(scope, 'branch_financial_records', 'update')
  if (!canManage) {
    throw createError({
      statusCode: 403,
      statusMessage:
        'Only the Branch Pastor, Treasurer or Area admin can manage this branch passcode',
    })
  }
  const existing = await adminFetch<{ data: Array<{ branch: string; token: string }> }>(
    event,
    '/items/finance_requisition_links',
    {
      query: {
        filter: { branch: { _eq: form.branch } },
        fields: 'branch,token',
        limit: 1,
      },
    },
  ).then((res) => res.data[0])
  const now = new Date().toISOString()
  if (existing && form.action === 'ensure') {
    return {
      data: {
        branch: form.branch,
        branch_name: branch.name,
        token: existing.token,
        passcode: null,
        reset: false,
        path: `/requisition/${existing.token}`,
      },
    }
  }
  const passcode = randomBytes(4).toString('hex').toUpperCase()
  const passcode_hash = hashAttendancePin(passcode)
  const token = existing?.token ?? randomBytes(16).toString('hex')
  if (existing) {
    await adminFetch(
      event,
      `/items/finance_requisition_links/${encodeURIComponent(form.branch)}`,
      {
        method: 'PATCH',
        body: {
          token,
          passcode_hash,
          updated_by: scope.session.user.id,
          updated_at: now,
        },
      },
    )
  } else {
    await adminFetch(event, '/items/finance_requisition_links', {
      method: 'POST',
      body: {
        branch: form.branch,
        token,
        passcode_hash,
        updated_by: scope.session.user.id,
        updated_at: now,
      },
    })
  }
  return {
    data: {
      branch: form.branch,
      branch_name: branch.name,
      token,
      passcode,
      reset: Boolean(existing),
      path: `/requisition/${token}`,
    },
  }
})
