import type { H3Event } from 'h3'
import { personFormSchema, registrationFormSchema } from '@afc/shared'
import {
  buildGroupRegistrationDigestText,
  groupMemberKey,
  groupRegistrationsUrl,
  splitGroupReplay,
  toStaffPayload,
} from '../../../utils/event-registration-completion'
import {
  can,
  createItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  resolveBranch,
  scopeFilter,
  throwStoreUnavailable,
  type PortalScope,
} from '../../../utils/portal'
import { requireEventArea } from '../../../utils/event-access'
import { directusFetch } from '../../../utils/directus'
import { confirmationTransportFor } from '../../../utils/registration-confirmation'
import {
  resolveTicketChannel,
  type TicketRecipient,
} from '../../../utils/ticket-delivery'
import {
  makeLiveWhatsappTransport,
  resolveWhatsappEnv,
  toE164Digits,
} from '../../../utils/whatsapp-transport'

/** Smallest defensible batch cap: keeps one request inside Directus limits. */
const MAX_GROUP_MEMBERS = 50

/**
 * Full membership fields carried by a directory participant (AFC-1367 phase
 * 4). Reusing the person form's own field definitions keeps enums and
 * optional-text normalisation identical to the staff People form.
 */
const groupMemberProfileSchema = personFormSchema.pick({
  other_names: true,
  gender: true,
  marital_status: true,
  education_level: true,
  primary_level: true,
  secondary_level: true,
  secondary_department: true,
  post_secondary_status: true,
  undergraduate_level: true,
  admission_year: true,
  course_of_study: true,
  institution: true,
  graduation_year: true,
  post_tertiary_status: true,
  employment_status: true,
  occupation: true,
  years_experience: true,
  alternate_phone: true,
  address_house_number: true,
  address_street: true,
  address_bus_stop: true,
  address_landmark: true,
  address_lga: true,
  address_city: true,
  address_state: true,
  address_country: true,
  address_latitude: true,
  address_longitude: true,
})

const PROFILE_PERSON_FIELDS = [
  'id',
  'address_house_number',
  'address_street',
  'address_bus_stop',
  'address_landmark',
  'address_lga',
  'address_city',
  'address_state',
  'address_country',
] as const

function composeAddress(row: Record<string, unknown>): string | null {
  const text = (key: string) => String(row[key] ?? '').trim()
  const street = [text('address_house_number'), text('address_street')]
    .filter(Boolean)
    .join(' ')
  const lines = [
    street,
    text('address_bus_stop') ? `Bus stop: ${text('address_bus_stop')}` : '',
    text('address_landmark') ? `Landmark: ${text('address_landmark')}` : '',
    [text('address_lga'), text('address_city'), text('address_state')]
      .filter(Boolean)
      .join(', '),
    text('address_country') || 'Nigeria',
  ].filter((part) => part !== '')
  return lines.length > 0 ? lines.join('\n') : null
}

/**
 * Staff group registration (AFC-470 §4): N members, one `group_code`.
 *
 * Staff-only (create grant). Every member is validated up front against
 * `registrationFormSchema`, so one bad row rejects the whole batch before
 * anything is written. Idempotency keys on (event, group_code, normalized
 * phone/email+name) are checked against the event's existing rows: a retry
 * with the same keys creates zero new rows and answers with the original
 * rows instead.
 *
 * `group_code` persistence: `event_registrations.group_code` (nullable
 * text, <=64 chars, data-model.md §3.2, migration 20261020_0017) stores
 * the validated code on every created row. The S4 group-record page
 * queries by (event, group_code) and the idempotency key has stored
 * ground truth instead of a request-echoed value.
 *
 * Sequential creates are not a DB transaction (Directus REST has none), so
 * a mid-batch failure returns the ids already written; retrying the same
 * payload then skips those rows via the idempotency check instead of
 * duplicating them.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  await requireEventArea(event, scope, id, 'registration', {
    collection: 'event_registrations',
    action: 'create',
  })
  // AFC-566: scope-gate + idempotency read below hit 0021 registers.
  // Unreadable store → named error, never a bare 500; deliberate 4xx
  // (scope 404s, validation) pass through. The create loop below keeps
  // its own group_partial_failure 502, which also passes through.
  let eventRow: Record<string, unknown>
  try {
    eventRow = await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      // `title` feeds the AFC-1307a group digest line; scoped read of the
      // same row the route already loads.
      fields: ['id', 'branch', 'title'],
      scope: eventScopeFilter(scope),
    })
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  // The staff form no longer asks for a code: it sends a generated batch
  // reference. A missing code is still accepted here (a direct API caller or
  // an older client) and gets one generated server-side, so the route never
  // requires a value the operator has to invent.
  let groupCode = String(body.group_code ?? '').trim()
  if (!groupCode) {
    const now = new Date()
    const day = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`
    groupCode = `GRP-${day}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`
  }
  const members = body.members
  const fields: Record<string, string> = {}
  if (groupCode.length > 64) fields.group_code = 'Keep the group code to 64 characters'
  if (!Array.isArray(members) || members.length === 0) {
    fields.members = 'Add at least one member to the group'
  } else if (members.length > MAX_GROUP_MEMBERS) {
    fields.members = `A group holds at most ${MAX_GROUP_MEMBERS} members per submission`
  }
  if (Object.keys(fields).length > 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Some group fields need attention',
      data: { code: 'validation_error', fields },
    })
  }

  const validMembers: Array<Record<string, unknown>> = []
  const memberProfiles: Array<Record<string, unknown> | null> = []
  const memberErrors: Record<string, string> = {}
  const memberPersonIds: Array<string | null> = []
  const requestedPersonIds = new Set<string>()
  ;(members as Array<Record<string, unknown>>).forEach((member, index) => {
    const parsed = registrationFormSchema.safeParse({ ...(member as object), event: id })
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = `members.${index}.${issue.path.map(String).join('.')}`
        if (!memberErrors[key]) memberErrors[key] = issue.message
      }
      return
    }
    const rawProfile =
      member.profile && typeof member.profile === 'object'
        ? (member.profile as Record<string, unknown>)
        : null
    let profile: Record<string, unknown> | null = null
    if (rawProfile && Object.keys(rawProfile).length > 0) {
      const parsedProfile = groupMemberProfileSchema.safeParse(rawProfile)
      if (!parsedProfile.success) {
        for (const issue of parsedProfile.error.issues) {
          const key = `members.${index}.profile.${issue.path.map(String).join('.')}`
          if (!memberErrors[key]) memberErrors[key] = issue.message
        }
        return
      }
      profile = parsedProfile.data as Record<string, unknown>
    }
    const branch = resolveBranch(scope, parsed.data.branch, { allowAreaWide: true })
    const personId =
      typeof member.person_id === 'string' && member.person_id.trim()
        ? member.person_id.trim()
        : null
    if (personId) requestedPersonIds.add(personId)
    memberPersonIds.push(personId)
    memberProfiles.push(profile)
    validMembers.push({
      ...toStaffPayload(parsed.data),
      event: id,
      branch: branch ?? eventRow.branch ?? null,
      group_code: groupCode,
    })
  })

  if (Object.keys(memberErrors).length > 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Some group members need attention — nothing was registered',
      data: { code: 'validation_error', fields: memberErrors },
    })
  }

  // Link directory rows the staff picked, but only rows this session may read.
  // A stale or out-of-scope id is dropped rather than failing the batch: the
  // registration itself is still valid and the name/contact are carried on it.
  const peopleById = new Map<string, Record<string, unknown>>()
  if (requestedPersonIds.size > 0) {
    try {
      const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
        filter: mergeFilters(
          { id: { _in: [...requestedPersonIds] } },
          scopeFilter(scope),
        ),
        fields: [...PROFILE_PERSON_FIELDS],
        limit: -1,
      })
      for (const row of people.data) peopleById.set(String(row.id), row)
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode) throw error
      throwStoreUnavailable(error, 'people_store', '0021')
    }
  }

  // Persist the full membership details before any registration row exists, so
  // a validation failure leaves the batch untouched. A role without people
  // update still gets the registrations (the pre-existing behaviour) but the
  // profile edits are skipped rather than failing the whole batch.
  const hasProfileWrites = memberProfiles.some((profile) => profile !== null)
  let profilesUpdated = 0
  if (hasProfileWrites && can(scope, 'people', 'update')) {
    for (let index = 0; index < validMembers.length; index += 1) {
      const personId = memberPersonIds[index]
      const profile = memberProfiles[index]
      if (!personId || !profile) continue
      const existingPerson = peopleById.get(personId)
      if (!existingPerson) continue
      const merged = { ...existingPerson, ...profile }
      const patch: Record<string, unknown> = {
        ...profile,
        address: composeAddress(merged),
      }
      try {
        await directusFetch(event, `/items/people/${personId}`, {
          method: 'PATCH',
          accessToken: scope.token,
          body: patch,
        })
        profilesUpdated += 1
      } catch (error) {
        throw createError({
          statusCode: 502,
          statusMessage:
            'The member profile could not be updated — nothing was registered. Check the membership details and retry.',
          data: {
            code: 'group_profile_update_failed',
            member_index: index,
            cause: (error as { message?: string }).message ?? 'unknown',
          },
        })
      }
    }
  }
  memberPersonIds.forEach((personId, index) => {
    const row = validMembers[index]
    if (!row) return
    row.person = personId && peopleById.has(personId) ? personId : null
  })

  let existing: { data: Record<string, unknown>[] }
  try {
    existing = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_registrations',
      {
        filter: { event: { _eq: id } },
        fields: ['registrant_first_name', 'registrant_last_name', 'email', 'phone'],
        limit: -1,
      },
    )
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
  const existingKeys = new Set(
    existing.data.map((row) => groupMemberKey(id, groupCode, row)),
  )
  const { toCreate, skipped } = splitGroupReplay(
    existingKeys,
    id,
    groupCode,
    validMembers,
  )

  const created: Array<Record<string, unknown>> = []
  const createdIds: string[] = []
  try {
    for (const payload of toCreate) {
      const row = await createItem<Record<string, unknown>>(
        event,
        scope,
        'event_registrations',
        payload,
      )
      created.push({ ...row, id: String(row.id) })
      createdIds.push(String(row.id))
    }
  } catch (cause) {
    throw createError({
      statusCode: 502,
      statusMessage: `Saved ${created.length} of ${toCreate.length} new members before failing — retry the same payload; written rows are skipped, never duplicated`,
      data: {
        code: 'group_partial_failure',
        group_code: groupCode,
        created_ids: createdIds,
        cause: (cause as { message?: string }).message ?? 'unknown',
      },
    })
  }

  // AFC-1307a Slice 2b — ONE digest per batch for the phone-less members,
  // to the registering staff/assistant's WhatsApp (their own consent gates)
  // with email fallback. Best-effort: a digest failure is logged, never an
  // error state on the batch, and the response above is unchanged.
  await sendGroupDigestBestEffort(event, scope, {
    eventId: id,
    eventTitle: String(eventRow.title ?? ''),
    groupCode,
    created,
    actor: {
      personId: scope.session.user.personId,
      email: scope.session.user.email,
    },
  })

  return {
    data: created,
    meta: {
      group_code: groupCode,
      created: created.length,
      skipped: skipped.length,
      total: validMembers.length,
      profiles_updated: profilesUpdated,
    },
  }
})

/** F4: per-process minute window for group digest sends. */
const digestMinuteWindow = { startedAtMs: 0, count: 0 }
function digestSendsThisMinute(now = Date.now()): number {
  if (now - digestMinuteWindow.startedAtMs >= 60_000) {
    digestMinuteWindow.startedAtMs = now
    digestMinuteWindow.count = 0
  }
  return digestMinuteWindow.count
}
function recordDigestSend(now = Date.now()): void {
  digestSendsThisMinute(now)
  digestMinuteWindow.count += 1
}

/** F3: read the digest template gate from message_templates, fail closed. */
async function readDigestWhatsappTemplate(
  event: H3Event,
  serverToken: string,
): Promise<{ approvalStatus: string | null; providerTemplateId: string | null } | null> {
  try {
    const response = await directusFetch<{
      data: Array<{ approval_status: string | null; provider_template_id: string | null }>
    }>(event, '/items/message_templates', {
      method: 'GET',
      accessToken: serverToken,
      query: {
        filter: { key: { _eq: 'group_digest_wa' } },
        limit: 1,
        fields: 'approval_status,provider_template_id',
      },
    })
    const row = response.data[0]
    if (!row) return null
    return {
      approvalStatus: row.approval_status ?? null,
      providerTemplateId: row.provider_template_id ?? null,
    }
  } catch {
    return null
  }
}

/**
 * Resolve + send the group digest, swallowing every failure into a single
 * structured `group_digest` log line (event id, group code, member count,
 * channel, outcome, reason — never member names or ticket codes).
 * WhatsApp rides the assistant's OWN consent gates via
 * `resolveTicketChannel` (no forked rules): latest consent_records row for
 * their person decides consent/opt-out, an unreadable store resolves to
 * no consent, and an unconfigured digest template (env
 * WHATSAPP_TEMPLATE_NAME_DIGEST, set only after Meta approves it) falls
 * back to email. The email leg rides the AFC-1286 recording transport —
 * the assistant's session email needs no consent read.
 */
async function sendGroupDigestBestEffort(
  event: H3Event,
  scope: PortalScope,
  input: {
    eventId: string
    eventTitle: string
    groupCode: string
    created: Array<Record<string, unknown>>
    actor: { personId: string | null; email: string }
  },
): Promise<void> {
  const logLine = (fields: {
    channel: 'whatsapp' | 'email'
    outcome: 'queued' | 'sent' | 'skipped' | 'failed'
    reason: string | null
    memberCount: number
  }): void => {
    console.info(
      JSON.stringify({
        event: 'group_digest',
        event_id: input.eventId,
        group_code: input.groupCode,
        member_count: fields.memberCount,
        channel: fields.channel,
        outcome: fields.outcome,
        reason: fields.reason,
      }),
    )
  }
  try {
    const phoneless = input.created.filter(
      (row) => toE164Digits(String(row.phone ?? '')).length < 7,
    )
    if (phoneless.length === 0) return
    const digestText = buildGroupRegistrationDigestText({
      eventName: input.eventTitle,
      groupCode: input.groupCode,
      members: phoneless.map((row) => ({
        name: `${String(row.registrant_first_name ?? '')} ${String(row.registrant_last_name ?? '')}`.trim(),
        ticketCode: typeof row.ticket_code === 'string' ? row.ticket_code : null,
      })),
      registrationsUrl: groupRegistrationsUrl(
        String(useRuntimeConfig(event).public?.siteUrl ?? ''),
        input.eventId,
      ),
    })

    const emailFallback = async (reason: string | null): Promise<void> => {
      try {
        await confirmationTransportFor('email').send({
          to: input.actor.email,
          subject: `Group registration digest — ${input.groupCode}`,
          text: digestText,
        })
        logLine({
          channel: 'email',
          outcome: 'sent',
          reason,
          memberCount: phoneless.length,
        })
      } catch {
        logLine({
          channel: 'email',
          outcome: 'failed',
          reason: 'send_failed',
          memberCount: phoneless.length,
        })
      }
    }

    const env = resolveWhatsappEnv(useRuntimeConfig(event))
    if (!env) {
      await emailFallback('digest_template_unconfigured')
      return
    }
    const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
    const template = serverToken
      ? await readDigestWhatsappTemplate(event, serverToken)
      : null
    if (
      !template ||
      template.approvalStatus !== 'approved' ||
      !template.providerTemplateId
    ) {
      await emailFallback('template_not_approved')
      return
    }
    const contact = input.actor.personId
      ? await readAssistantContact(event, scope, input.actor.personId)
      : null
    const consent = input.actor.personId
      ? await readAssistantWhatsappConsent(event, scope, input.actor.personId)
      : null
    const recipient: TicketRecipient = {
      phone: contact?.phone ?? null,
      consentWhatsapp: consent?.consentWhatsapp === true,
      consentSms: false,
      isMinor: contact?.isMinor === true,
      // An adult staff actor passes the minor rule trivially; a recorded
      // minor actor honestly falls back (no guardian consent on file).
      guardianConsent: contact?.isMinor !== true,
      optedOut: consent?.optedOut === true,
    }
    const decision = resolveTicketChannel({
      recipient,
      // The digest template is env-wired: the operator sets
      // WHATSAPP_TEMPLATE_NAME_DIGEST only AFTER Meta approves it, so a
      // configured name is the deploy-side approval act (stated mapping,
      // not a forged DB read).
      template,
      // F4: a real per-process minute window, shared by this message type.
      sendsThisMinute: digestSendsThisMinute(),
    })
    if (decision.channel !== 'whatsapp') {
      await emailFallback(decision.reason)
      return
    }
    const transport = makeLiveWhatsappTransport(env, {
      onOutcome: (outcome) => {
        // F5: record the real async provider outcome (wamid or reason code).
        logLine({
          channel: 'whatsapp',
          outcome: outcome.accepted ? 'sent' : 'failed',
          reason: outcome.error,
          memberCount: phoneless.length,
        })
      },
    })
    const queued = transport.send({
      sendKey: `group-digest:${input.eventId}:${input.groupCode}`,
      channel: 'whatsapp',
      renderedText: digestText,
      to: recipient.phone ?? '',
      templateName: template.providerTemplateId,
      components: [{ type: 'body', parameters: [{ type: 'text', text: digestText }] }],
    })
    if (queued.accepted) {
      recordDigestSend()
      logLine({
        channel: 'whatsapp',
        outcome: 'queued',
        reason: null,
        memberCount: phoneless.length,
      })
    } else {
      logLine({
        channel: 'whatsapp',
        outcome: 'skipped',
        reason: 'transport_refused',
        memberCount: phoneless.length,
      })
    }
  } catch {
    // The whole leg is best-effort: an unexpected failure still leaves the
    // batch response intact and says so in one countable line.
    logLine({
      channel: 'email',
      outcome: 'failed',
      reason: 'digest_error',
      memberCount: -1,
    })
  }
}

/** The acting staff member's own person contact, scoped read, fail closed. */
async function readAssistantContact(
  event: H3Event,
  scope: PortalScope,
  personId: string,
): Promise<{ phone: string | null; isMinor: boolean } | null> {
  try {
    const rows = await listItems<{ phone: string | null; is_minor: boolean | null }>(
      event,
      scope,
      'people',
      { filter: { id: { _eq: personId } }, fields: ['phone', 'is_minor'], limit: 1 },
    )
    const row = rows.data[0] ?? null
    return row ? { phone: row.phone ?? null, isMinor: row.is_minor === true } : null
  } catch {
    return null
  }
}

/** The acting staff member's own WhatsApp consent, newest first, fail closed. */
async function readAssistantWhatsappConsent(
  event: H3Event,
  scope: PortalScope,
  personId: string,
): Promise<{ consentWhatsapp: boolean; optedOut: boolean } | null> {
  try {
    const rows = await listItems<{ granted: boolean | null }>(
      event,
      scope,
      'consent_records',
      {
        filter: {
          person: { _eq: personId },
          channel: { _eq: 'whatsapp' },
          // F2: channel opt-in only; an invite vouch or expired grant is not
          // durable WhatsApp consent.
          consent_type: { _eq: 'channel' },
          _or: [
            { expires_at: { _null: true } },
            { expires_at: { _gt: new Date().toISOString() } },
          ],
        },
        sort: '-created_at,-id',
        fields: ['granted'],
        limit: 1,
      },
    )
    const latest = rows.data[0] ?? null
    if (!latest) return null
    return {
      consentWhatsapp: latest.granted === true,
      optedOut: latest.granted === false,
    }
  } catch {
    return null
  }
}
