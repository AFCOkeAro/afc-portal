import { directusFetch } from '../../utils/directus'
import {
  can,
  getPortalScope,
  requireCan,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
} from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'
import { loadPursePersonNames } from '../../utils/youth-purse'
import {
  DEPARTMENT_DISBURSE_ROLES,
  ensureDepartmentFundsEnabled,
  getVisibleDepartment,
  loadDepartmentApprovers,
  loadDepartmentPurseActor,
  loadDepartmentRoleIds,
} from '../../utils/department-purse'

/** GET /api/department-purse/transactions?account=<uuid> — statement + monthly summary. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'read')
  const query = getQuery(event)
  const accountId = typeof query.account === 'string' ? query.account : ''
  if (!accountId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a purse account',
      data: { code: 'account_required' },
    })
  }
  const token = await initiativeToken(event)
  try {
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/department_purse_accounts/${accountId}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    const account = accountRes.data
    const department = account
      ? await getVisibleDepartment(event, scope, token, String(account.department ?? ''))
      : null
    if (!account || !department) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That purse account was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    requirePositionalDepartmentModule(scope, department.id, 'purse')
    ensureDepartmentFundsEnabled(department)
    const txRes = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/department_purse_transactions',
      {
        accessToken: token,
        query: {
          filter: { account: { _eq: accountId } },
          fields: '*',
          sort: '-entry_date,-created_at',
          limit: -1,
        },
      },
    )
    const actor = await loadDepartmentPurseActor(event, scope, token)
    const approvers = await loadDepartmentApprovers(event, token, department)
    const secretaryIds = await loadDepartmentRoleIds(
      event,
      token,
      department.id,
      DEPARTMENT_DISBURSE_ROLES,
    )
    interface TxEntry {
      id: string
      entry_date?: string | null
      entry_type?: string | null
      amount: number
      approver_person?: string | null
      approval_status?: string | null
      [key: string]: unknown
    }
    const entries: TxEntry[] = (txRes.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
      amount: Number(row.amount || 0),
      approver_person: row.approver_person ? String(row.approver_person) : null,
      approval_status: row.approval_status ? String(row.approval_status) : 'pending',
    }))
    const byMonth = new Map<string, { month: string; inflow: number; outflow: number }>()
    for (const row of entries) {
      const month = String(row.entry_date ?? '').slice(0, 7)
      if (!month) continue
      const bucket = byMonth.get(month) ?? { month, inflow: 0, outflow: 0 }
      if (row.entry_type === 'outflow') bucket.outflow += Number(row.amount || 0)
      else bucket.inflow += Number(row.amount || 0)
      byMonth.set(month, bucket)
    }
    const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month))
    let running = Number(account.opening_balance || 0)
    const summary = months.map((bucket) => {
      const opening = running
      const closing = opening + bucket.inflow - bucket.outflow
      running = closing
      return {
        month: bucket.month,
        opening,
        inflow: bucket.inflow,
        outflow: bucket.outflow,
        closing,
      }
    })
    summary.reverse()
    const approverRoleByPerson = new Map(
      approvers.map((approver) => [approver.person, approver.role_label]),
    )
    const approverIds = [
      ...new Set(
        entries
          .map((row) => row.approver_person ?? '')
          .filter((value): value is string => Boolean(value)),
      ),
    ]
    const approverNames = await loadPursePersonNames(event, token, approverIds)
    const isAdmin = actor.isAdmin
    const canEditRole =
      can(scope, 'departments', 'create') || can(scope, 'departments', 'update')
    const isSecretary = Boolean(actor.personId && secretaryIds.has(actor.personId))
    const canDisburseRole = isAdmin || isSecretary
    const isApproverEligible = Boolean(
      actor.personId && approvers.some((approver) => approver.person === actor.personId),
    )
    const enrichedEntries = entries.map((row) => {
      const isOutflow = row.entry_type === 'outflow'
      const status = String(row.approval_status ?? 'pending')
      const approverPerson = row.approver_person ?? null
      const assignedToActor = Boolean(
        isOutflow && approverPerson && actor.personId === approverPerson,
      )
      const canApprove =
        status === 'pending' &&
        (isOutflow ? assignedToActor && isApproverEligible : canEditRole || isAdmin)
      return {
        ...row,
        approver_person: approverPerson,
        approver_person_name: approverPerson
          ? (approverNames.get(approverPerson) ?? null)
          : null,
        approver_role: approverPerson
          ? (approverRoleByPerson.get(approverPerson) ?? null)
          : null,
        can_approve: canApprove,
        can_reject: canApprove,
        can_disburse: isOutflow && status === 'approved' && canDisburseRole,
        can_reset: status === 'rejected' && (canDisburseRole || canEditRole),
      }
    })
    return {
      data: enrichedEntries,
      meta: {
        account: {
          ...account,
          id: accountId,
          department: department.id,
          department_name: department.name,
          department_type: department.department_type,
          scope_label: department.department_type === 'group' ? 'Group' : 'Department',
          display_name: account.name ? String(account.name) : `${department.name} Purse`,
          opening_balance: Number(account.opening_balance || 0),
          balance: running,
        },
        summary,
        actor: {
          person_id: actor.personId,
          name: actor.name,
          is_admin: isAdmin,
          is_secretary: isSecretary,
          can_disburse: canDisburseRole,
          can_edit: canEditRole || isAdmin,
          is_approver: isApproverEligible,
        },
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_purse', '0211')
  }
})
