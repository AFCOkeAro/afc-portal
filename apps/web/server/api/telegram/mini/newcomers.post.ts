import { visitorFormSchema } from '@afc/shared'
import { checkCrossBranchVisit } from '../../../utils/member-check'
import { createItem, resolveBranch, throwValidation } from '../../../utils/portal'
import { notifyNewcomerFollowUpAssigned } from '../../../utils/telegram-notify'
import {
  miniBranchInScope,
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'

/** POST /api/telegram/mini/newcomers — capture a newcomer from the mini app. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canCreateNewcomer) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot add newcomers',
      data: { code: 'forbidden' },
    })
  }
  const parsed = visitorFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const branch = resolveBranch(access.scope, form.branch)
  if (!branch) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a branch for this newcomer',
      data: { code: 'validation_error', fields: { branch: 'Choose a branch' } },
    })
  }
  if (!miniBranchInScope(access, branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const crossBranch = (
    await checkCrossBranchVisit(
      event,
      branch,
      form.phone ?? null,
      form.email ?? null,
    ).catch(() => ({ isCrossBranch: false }))
  ).isCrossBranch
  const created = await createItem<Record<string, unknown>>(
    event,
    access.scope,
    'visitors',
    {
      branch,
      visitor_first_name: form.visitor_first_name,
      visitor_last_name: form.visitor_last_name,
      email: form.email ?? null,
      phone: form.phone ?? null,
      visit_date: form.visit_date,
      event: form.event ?? null,
      age_group: form.age_group,
      invited_by: form.invited_by ?? null,
      follow_up_owner: form.follow_up_owner ?? null,
      next_follow_up_date: form.next_follow_up_date ?? null,
      notes: form.notes ?? null,
      status: form.status,
      address: form.address ?? null,
      campaign: form.campaign ?? null,
      source: form.source ?? null,
      is_cross_branch_visit: crossBranch,
    },
  )
  const visitorId = String(created.id)
  notifyNewcomerFollowUpAssigned(
    event,
    visitorId,
    form.follow_up_owner,
    `${form.visitor_first_name} ${form.visitor_last_name}`.trim(),
    form.next_follow_up_date,
  )
  return { data: { ...created, id: visitorId } }
})
