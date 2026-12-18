import { YOUTH_OFFICER_ROLE_LABELS } from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import {
  can,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import {
  actorHasPurseOfficerRole,
  fetchActivePurseOfficers,
  isPurseAdmin,
  loadPurseActor,
  loadPurseEntities,
  loadPursePersonNames,
  loadPurseScopeContext,
  officerCoversAccount,
  purseAccountInScope,
  PURSE_APPROVER_ROLES,
  PURSE_SECRETARY_ROLE,
} from '../../../utils/youth-purse'

/** GET /api/youth/purse/transactions?account=<uuid> — account statement + monthly summary. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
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
    const { entities, allowedBranchIds, allowedZoneIds, allowedAreaIds } =
      await loadPurseEntities(event, scope, token)
    const sets = { allowedBranchIds, allowedZoneIds, allowedAreaIds }
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/youth_purse_accounts/${accountId}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    const account = accountRes.data
    if (!account || !purseAccountInScope(account, sets)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That purse account was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    const txRes = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_purse_transactions',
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
    const ctx = await loadPurseScopeContext(event, token, account)
    const actor = await loadPurseActor(event, scope, token)
    const [approverOfficers, secretaryOfficers] = await Promise.all([
      fetchActivePurseOfficers(event, token, PURSE_APPROVER_ROLES),
      fetchActivePurseOfficers(event, token, [PURSE_SECRETARY_ROLE]),
    ])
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
    const scopeId =
      account.scope_level === 'branch'
        ? String(account.branch ?? '')
        : account.scope_level === 'zone'
          ? String(account.zone ?? '')
          : String(account.area ?? '')
    const scopeName =
      account.scope_level === 'branch'
        ? (entities.branches.find((b) => b.id === scopeId)?.name ?? 'Branch')
        : account.scope_level === 'zone'
          ? (entities.zones.find((z) => z.id === scopeId)?.name ?? 'Zone')
          : (entities.areas.find((a) => a.id === scopeId)?.name ?? 'Area')
    const approverIds = [
      ...new Set(
        entries
          .map((row) => row.approver_person ?? '')
          .filter((value): value is string => Boolean(value)),
      ),
    ]
    const approverNames = await loadPursePersonNames(event, token, approverIds)
    const rolesByPerson = new Map<string, Set<string>>()
    for (const officer of approverOfficers) {
      if (!officerCoversAccount(officer, ctx)) continue
      const roles = rolesByPerson.get(officer.person) ?? new Set<string>()
      roles.add(officer.role)
      rolesByPerson.set(officer.person, roles)
    }
    const approverRoleByPerson = new Map<string, string>()
    for (const [person, roles] of rolesByPerson) {
      approverRoleByPerson.set(
        person,
        [...roles].map((role) => YOUTH_OFFICER_ROLE_LABELS[role] ?? role).join(' / '),
      )
    }
    const isAdmin = isPurseAdmin(scope)
    const canEditRole =
      can(scope, 'youth_profiles', 'create') || can(scope, 'youth_profiles', 'update')
    const isSecretary = actorHasPurseOfficerRole(
      actor.personId,
      secretaryOfficers,
      [PURSE_SECRETARY_ROLE],
      ctx,
    )
    const canDisburseRole = isAdmin || isSecretary
    const isApproverOfficer = actorHasPurseOfficerRole(
      actor.personId,
      approverOfficers,
      PURSE_APPROVER_ROLES,
      ctx,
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
        (isOutflow ? assignedToActor && isApproverOfficer : canEditRole || isAdmin)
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
          scope_name: scopeName,
          display_name: account.name ? String(account.name) : `${scopeName} Youth Purse`,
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
          is_approver_officer: isApproverOfficer,
        },
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_purse', '0198')
  }
})
