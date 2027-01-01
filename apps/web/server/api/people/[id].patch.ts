import {
  LIFE_STATUSES,
  normalizeWorkerRoleLabels,
  personFormNeedsGuardian,
  personFormSchema,
  toPersonPayload,
  toPostgresTextArray,
} from '@afc/shared'
import {
  ageFromDob,
  can,
  departmentLeaderPersonIds,
  findScopedItem,
  getPortalScope,
  isHidden,
  listItems,
  mergeFilters,
  requireCan,
  resolveBranch,
  scopeFilter,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import { notifySuperAdminsTelegramLink } from '../../utils/telegram-linked'
import { directusAdminToken } from '../../utils/directus-admin'
import {
  ensureGuardianHousehold,
  validateGuardianForPerson,
} from '../../utils/guardian-household'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'update')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A person id is required' })
  const deptPersonIds = await departmentLeaderPersonIds(event, scope)
  if (deptPersonIds !== null && !deptPersonIds.includes(id)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Person not found in your assigned departments',
      data: { code: 'not_found' },
    })
  }
  const existing = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'people',
    id,
    { fields: ['id', 'date_of_birth', 'is_minor', 'email', 'guardian', 'life_status'] },
  )

  const body = (await readBody(event)) as Record<string, unknown>

  const telegramKeys = Object.keys(body)
  if (
    telegramKeys.length > 0 &&
    telegramKeys.every(
      (key) => key === 'telegram_chat_id' || key === 'telegram_report_mode',
    )
  ) {
    const patch: Record<string, unknown> = {}
    if (Object.prototype.hasOwnProperty.call(body, 'telegram_chat_id')) {
      const raw = body.telegram_chat_id
      const value = typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null
      if (value !== null && !/^-?\d{6,20}$/.test(value)) {
        throw createError({
          statusCode: 400,
          statusMessage:
            'Enter a valid Telegram chat id (digits, e.g. 123456789 or -1001234567890)',
          data: {
            code: 'validation_error',
            fields: { telegram_chat_id: 'Invalid Telegram chat id' },
          },
        })
      }
      patch.telegram_chat_id = value
    }
    if (Object.prototype.hasOwnProperty.call(body, 'telegram_report_mode')) {
      const mode = String(body.telegram_report_mode ?? '').trim()
      if (!['staff', 'full', 'youth_only', 'none'].includes(mode)) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Choose a valid Telegram report mode',
          data: {
            code: 'validation_error',
            fields: { telegram_report_mode: 'Invalid Telegram report mode' },
          },
        })
      }
      patch.telegram_report_mode = mode
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      id,
      patch,
    )
    if (
      typeof patch.telegram_chat_id === 'string' &&
      patch.telegram_chat_id !== '' &&
      patch.telegram_chat_id !== String(existing.telegram_chat_id ?? '')
    ) {
      await notifySuperAdminsTelegramLink(event, {
        chatId: patch.telegram_chat_id,
        source: 'person',
        personId: String(id),
      }).catch(() => 0)
    }
    return { data: updated }
  }

  const canChangeLifeStatus = scope.isArea
  if (
    Object.keys(body).length === 1 &&
    typeof body.life_status === 'string' &&
    LIFE_STATUSES.includes(body.life_status as (typeof LIFE_STATUSES)[number])
  ) {
    if (!canChangeLifeStatus) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Only an area administrator can change a person life status',
        data: { code: 'life_status_area_only' },
      })
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      id,
      { life_status: body.life_status },
    )
    return { data: updated }
  }

  const PERSON_STATUS_VALUES = [
    'active',
    'archived',
    'deceased',
    'left',
    'unknown',
    'disciplined',
    'retired',
  ]
  if (
    Object.keys(body).length === 1 &&
    typeof body.status === 'string' &&
    PERSON_STATUS_VALUES.includes(body.status)
  ) {
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      id,
      { status: body.status },
    )
    return { data: updated }
  }

  // Admin edit of the worker register offices (role + appointment year).
  // Only this field may be sent: a malformed role list is refused rather than
  // silently dropping an office. Labels are stored in the canonical
  // 'Teacher (2019)' / 'Usher' shape shared with the sheet import.
  if (
    Object.keys(body).length === 1 &&
    Object.prototype.hasOwnProperty.call(body, 'worker_roles')
  ) {
    const normalized = normalizeWorkerRoleLabels(body.worker_roles)
    if (normalized === null) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Enter a valid worker office and appointment year',
        data: {
          code: 'validation_error',
          fields: {
            worker_roles:
              'Use standard offices with an optional four-digit year (for example Teacher (2019)).',
          },
        },
      })
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      id,
      { worker_roles: toPostgresTextArray(normalized) },
    )
    return { data: { ...updated, worker_roles: normalized } }
  }

  // Clearing the member-supplied review flag after the office has checked
  // the record. Single-field fast path like the status toggle above: the
  // full person form below knows nothing about this workflow flag. Closing
  // the open verification tasks rides along best-effort — a task-close
  // failure never fails the flag clear itself.
  if (
    Object.keys(body).length === 1 &&
    (body as Record<string, unknown>).profile_review_pending === false
  ) {
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'people',
      id,
      { profile_review_pending: false },
    )
    try {
      const open = await listItems<{ id: string | number }>(event, scope, 'tasks', {
        filter: {
          related_type: { _eq: 'person' },
          related_id: { _eq: id },
          status: { _in: ['todo', 'in_progress', 'blocked'] },
        },
        fields: ['id'],
        limit: -1,
      })
      for (const row of open.data ?? []) {
        await updateItem(event, scope, 'tasks', String(row.id), {
          status: 'done',
        }).catch(() => null)
      }
    } catch {
      // The flag is cleared; leftover tasks close from the tasks page.
    }
    return { data: updated }
  }

  const parsed = personFormSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (
    form.life_status !== String(existing.life_status ?? 'active') &&
    !canChangeLifeStatus
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only an area administrator can change a person life status',
      data: { code: 'life_status_area_only' },
    })
  }
  if (personFormNeedsGuardian(form)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A guardian is required for a person under 18',
      data: {
        code: 'validation_error',
        fields: { guardian: 'Add a guardian before saving a minor' },
      },
    })
  }

  const branch = resolveBranch(scope, form.branch)
  const age = ageFromDob(form.date_of_birth)
  const adminToken = await directusAdminToken(event).catch(() => scope.token)
  if (form.guardian) {
    await findScopedItem(event, scope, 'people', form.guardian, { fields: ['id'] })
    await validateGuardianForPerson(event, adminToken, form.guardian, id)
  }
  const payload: Record<string, unknown> = {
    ...toPersonPayload({ ...form, branch: branch ?? undefined }),
    is_minor: age !== null && age < 18,
  }
  if (isHidden(scope, 'people', 'date_of_birth')) {
    payload.date_of_birth = existing.date_of_birth as string | null
    payload.is_minor = existing.is_minor as boolean | null
  }
  const prevStoredEmail = String(existing.email ?? '')
    .trim()
    .toLowerCase()
  const nextStoredEmail = String(payload.email ?? '')
    .trim()
    .toLowerCase()
  if (nextStoredEmail && nextStoredEmail !== prevStoredEmail) {
    payload.email_bounced = false
    payload.email_bounced_at = null
    payload.email_bounce_type = null
    payload.email_bounce_code = null
    payload.email_bounce_reason = null
    payload.email_bounce_address = null
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'people',
    id,
    payload,
  )
  const household = form.guardian
    ? await ensureGuardianHousehold(event, adminToken, id, form.guardian).catch(
        () => null,
      )
    : null
  // Keep linked registrations reachable: a corrected person email rewrites
  // the email snapshot on their registrations so ticket resends and team
  // emails stop using the stale address. Best-effort — a sync failure never
  // fails the person save itself.
  let registrationsSynced = 0
  const nextEmail = typeof payload.email === 'string' ? payload.email.trim() : ''
  const prevEmail = typeof existing.email === 'string' ? existing.email.trim() : ''
  if (
    nextEmail !== '' &&
    nextEmail.toLowerCase() !== prevEmail.toLowerCase() &&
    can(scope, 'event_registrations', 'update')
  ) {
    try {
      const linked = await listItems<{ id: string; email: string | null }>(
        event,
        scope,
        'event_registrations',
        {
          filter: mergeFilters({ person: { _eq: id } }, scopeFilter(scope)),
          fields: ['id', 'email'],
          limit: -1,
        },
      )
      for (const row of linked.data) {
        const current = typeof row.email === 'string' ? row.email.trim() : ''
        if (current.toLowerCase() === nextEmail.toLowerCase()) continue
        await updateItem(event, scope, 'event_registrations', String(row.id), {
          email: nextEmail,
        })
        registrationsSynced += 1
      }
    } catch {
      registrationsSynced = 0
    }
  }
  return {
    data: household ? { ...updated, household: household.householdId } : updated,
    meta: { registrationsSynced },
  }
})
