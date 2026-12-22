/* eslint-disable @typescript-eslint/no-explicit-any */
import { workerClaimSchema } from '@afc/shared'
import { directusBaseUrl, directusFetch } from '../../utils/directus'
import {
  checkPublicRateLimit,
  evictExpiredPublicRateLimitBuckets,
  resolveRateLimitKey,
} from '../../utils/public-rate-limit'
import { isHoneypotFilled } from '../../utils/public-registration-guard'
import {
  decideClaimReuse,
  findClaimCandidates,
  normalizeSurname,
  WORKER_HEADSHOT_MAX_BYTES,
  WORKER_HEADSHOT_TYPES,
} from '../../utils/worker-claims'
import {
  sendTelegramText,
  telegramConfigured,
  telegramConfigFromRuntime,
} from '../../utils/telegram'
import { isEmailBlockedForSend } from '../../utils/email-bounces'
import {
  fetchWorkerSheetRows,
  matchWorkerSheet,
  workerSheetDisplayName,
  workerSheetRoles,
  type WorkerSheetRow,
} from '../../utils/worker-sheet'

/**
 * POST /api/workers/claim — public worker profile claim (multipart).
 *
 * Proof is surname + date of birth plus manual approval by a role-holder:
 * no OTP channel is universal (no SMS, not every worker has email, not
 * every phone is on WhatsApp). The headshot is part of the claim and may
 * ride along here or be added later; a plain background is advised so it
 * can be stripped to the portrait alone.
 *
 * Abuse value is deliberately low: a submit only creates a *pending* row —
 * no account, no email, no state change — and the edge carries the same
 * rate limit + honeypot contract as the public registration form. All
 * store writes ride the server token; the public never touches Directus
 * credentials.
 */

let requestsSinceEviction = 0

function fieldErrors(error: {
  issues: Array<{ path: Array<string | number>; message: string }>
}) {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form')
    if (!fields[key]) fields[key] = issue.message
  }
  return fields
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Worker claims are not available right now.',
      data: { code: 'claims_unavailable' },
    })
  }

  const clientKey = resolveRateLimitKey(
    event.node.req.headers as Record<string, string | string[] | undefined>,
    event.node.req.socket?.remoteAddress,
  )
  const limit = checkPublicRateLimit(clientKey)
  requestsSinceEviction += 1
  if (requestsSinceEviction >= 100) {
    requestsSinceEviction = 0
    evictExpiredPublicRateLimitBuckets()
  }
  if (!limit.allowed) {
    const retrySecs = Math.max(1, Math.ceil(limit.retryAfterMs / 1000))
    setResponseHeader(event, 'Retry-After', retrySecs)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many attempts — try again shortly',
      data: { code: 'rate_limited', retryAfterMs: limit.retryAfterMs },
    })
  }

  const parts = await readMultipartFormData(event).catch(() => null)
  if (!parts) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Submit the claim form to continue',
      data: { code: 'invalid_claim' },
    })
  }
  const text: Record<string, unknown> = {}
  for (const part of parts) {
    if (part.name && !part.filename) {
      text[part.name] = Buffer.from(part.data).toString('utf8')
    }
  }
  if (isHoneypotFilled(text)) {
    // Honeypot: answer like a success without writing anything.
    return { data: { id: null, status: 'pending', matched: false } }
  }

  const parsed = workerClaimSchema.safeParse(text)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the highlighted fields and submit again',
      data: { code: 'invalid_claim', fields: fieldErrors(parsed.error) },
    })
  }
  const form = parsed.data
  const email = (form.email ?? '').trim().toLowerCase() || null
  const phone = (form.phone ?? '').trim() || null

  // The branch gates which reviewers see the claim; refuse an unknown one
  // rather than filing a claim no reviewer can reach.
  const branchRow = await directusFetch<{ data: { id: string } | null }>(
    event,
    `/items/branches/${form.branch}`,
    { accessToken: serverToken, query: { fields: 'id' } },
  ).catch(() => null)
  if (!branchRow?.data) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose your branch from the list',
      data: { code: 'invalid_claim', fields: { branch: 'Choose your branch' } },
    })
  }

  // Headshot is optional and best-effort: a failed upload never blocks the
  // claim itself — the photo can be added later, per the board rule.
  let headshotFile: string | null = null
  let headshotFailed = false
  const upload = parts.find((part) => part.name === 'headshot' && part.data?.length)
  if (upload) {
    if (upload.data.length > WORKER_HEADSHOT_MAX_BYTES) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That photo is larger than 5 MB',
        data: { code: 'invalid_claim', fields: { headshot: 'Keep photos under 5 MB' } },
      })
    }
    const mime = String(upload.type ?? 'application/octet-stream')
    if (!WORKER_HEADSHOT_TYPES.has(mime)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Photos must be JPEG, PNG or WebP',
        data: {
          code: 'invalid_claim',
          fields: { headshot: 'Send a JPEG, PNG or WebP photo' },
        },
      })
    }
    try {
      const body = new FormData()
      body.append(
        'file',
        new Blob([new Uint8Array(upload.data)], { type: mime }),
        String(upload.filename ?? 'headshot'),
      )
      const stored = await ($fetch as any)(`${directusBaseUrl(event)}/files`, {
        method: 'POST',
        body,
        headers: { Authorization: `Bearer ${serverToken}` },
      })
      headshotFile = String(stored?.data?.id ?? '') || null
      if (!headshotFile) headshotFailed = true
    } catch {
      headshotFailed = true
    }
  }

  const candidates = await findClaimCandidates(
    event,
    serverToken,
    form.surname,
    form.date_of_birth,
  )
  const personId: string | null = candidates.length === 1 ? candidates[0]!.id : null

  // Sheet fallback: the master worker roster lives in a link-shared Google
  // Sheet (read-only, best-effort). A unique sheet match becomes the claim
  // source; approval imports the row into people first. Ambiguous or
  // missing sheet rows stay for manual review like before.
  let sheetRow: WorkerSheetRow | null = null
  if (!personId) {
    const sheetRows = await fetchWorkerSheetRows().catch(() => [])
    const sheetMatches = matchWorkerSheet(sheetRows, form.surname, form.date_of_birth)
    if (sheetMatches.length === 1) sheetRow = sheetMatches[0]!
  }
  const source = sheetRow ? ('sheet' as const) : ('people' as const)

  // A worker's data never queues twice: an existing non-rejected claim for
  // the same person is returned as-is, and a person who already has a login
  // is pointed at sign-in instead of filing another row.
  if (personId) {
    const prior = await directusFetch<{ data: Array<{ id: string; status: string }> }>(
      event,
      '/items/worker_claims',
      {
        accessToken: serverToken,
        query: {
          filter: { person: { _eq: personId }, status: { _neq: 'rejected' } },
          fields: 'id,status',
          sort: '-created_at',
          limit: 1,
        },
      },
    ).catch(() => null)
    const linked = await directusFetch<{ data: Array<{ id: string }> }>(event, '/users', {
      accessToken: serverToken,
      query: {
        filter: JSON.stringify({
          _or: [
            { person: { _eq: personId } },
            { member_person: { _eq: personId } },
            ...(email ? [{ email: { _eq: email } }] : []),
          ],
        }),
        fields: 'id',
        limit: 1,
      },
    }).catch(() => null)
    const reuse = decideClaimReuse({
      existingClaim: prior?.data?.[0] ?? null,
      linkedUser: (linked?.data ?? []).length > 0,
    })
    if (reuse.action === 'duplicate') {
      return {
        data: {
          id: reuse.claimId,
          status: reuse.status,
          matched: true as const,
          source: 'people' as const,
          duplicate: true as const,
        },
      }
    }
    if (reuse.action === 'already_linked') {
      return {
        data: {
          id: null,
          status: 'approved' as const,
          matched: true as const,
          source: 'people' as const,
          already_linked: true as const,
        },
      }
    }
  }

  // Sheet matches queue once too: a non-rejected claim for the same sheet
  // row (or the same surname + DOB) returns as-is instead of filing a
  // duplicate — an approved claim means the worker is already confirmed.
  if (!personId && sheetRow) {
    const prior = await directusFetch<{
      data: Array<{
        id: string
        surname: string
        status: string
        sheet_wid: string | null
      }>
    }>(event, '/items/worker_claims', {
      accessToken: serverToken,
      query: {
        filter: {
          date_of_birth: { _eq: form.date_of_birth },
          status: { _neq: 'rejected' },
        },
        fields: 'id,surname,status,sheet_wid',
        limit: 20,
      },
    }).catch(() => null)
    const same = (prior?.data ?? []).find(
      (row) =>
        (typeof row.sheet_wid === 'string' &&
          row.sheet_wid !== '' &&
          row.sheet_wid === sheetRow.wid) ||
        String(row.surname ?? '')
          .trim()
          .toLowerCase() === form.surname.trim().toLowerCase(),
    )
    if (same) {
      return {
        data: {
          id: String(same.id),
          status: same.status,
          matched: true as const,
          source: 'sheet' as const,
          duplicate: true as const,
        },
      }
    }
  }
  // Generic same-person guard (Dec 2026 duplicate reports): a
  // non-rejected claim with the same normalised surname + DOB is the
  // same worker however they arrived (duplicate people rows, sheet
  // miss, phone typed differently) — return it instead of queueing
  // a third copy.
  const sameDob = await directusFetch<{
    data: Array<{ id: string; surname: string; status: string }>
  }>(event, '/items/worker_claims', {
    accessToken: serverToken,
    query: {
      filter: {
        date_of_birth: { _eq: form.date_of_birth },
        status: { _neq: 'rejected' },
      },
      fields: 'id,surname,status',
      limit: 20,
    },
  }).catch(() => null)
  const samePersonClaim = (sameDob?.data ?? []).find(
    (row) => normalizeSurname(row.surname) === normalizeSurname(form.surname),
  )
  if (samePersonClaim) {
    return {
      data: {
        id: String(samePersonClaim.id),
        status: samePersonClaim.status,
        matched: personId !== null || sheetRow !== null,
        source,
        duplicate: true as const,
      },
    }
  }

  const idempotencyKey =
    form.idempotency_key?.trim() ||
    `claim:${form.surname.trim().toLowerCase()}:${form.date_of_birth}:${form.branch}:${(phone ?? '').replace(/\D/g, '')}`

  const existing = await directusFetch<{ data: Array<{ id: string; status: string }> }>(
    event,
    '/items/worker_claims',
    {
      accessToken: serverToken,
      query: {
        filter: { idempotency_key: { _eq: idempotencyKey } },
        fields: 'id,status',
        limit: 1,
      },
    },
  ).catch(() => null)
  if (existing?.data?.[0]) {
    return {
      data: {
        id: existing.data[0]!.id,
        status: existing.data[0]!.status,
        matched: personId !== null || sheetRow !== null,
        duplicate: true as const,
      },
    }
  }

  try {
    const created = await directusFetch<{ data: { id: string } }>(
      event,
      '/items/worker_claims',
      {
        method: 'POST',
        accessToken: serverToken,
        body: {
          person: personId,
          surname: form.surname.trim(),
          date_of_birth: form.date_of_birth,
          phone,
          email,
          branch: form.branch,
          headshot_file: headshotFile,
          source,
          sheet_wid: sheetRow?.wid || null,
          status: 'pending',
          idempotency_key: idempotencyKey,
        },
      },
    )
    const matched = personId !== null || sheetRow !== null
    // Reviewer notification (Dec 2026): claims used to surface only when
    // someone opened the queue. Email the configured reviewers and ping
    // the Telegram ops/pastor chats when configured — best-effort only;
    // a notify failure never blocks or loses the claim.
    try {
      const notifyText = [
        '🙏 New worker claim to review',
        `Surname: ${form.surname.trim()}`,
        `Date of birth: ${form.date_of_birth}`,
        `Phone: ${phone ?? '—'} · Email: ${email ?? '—'}`,
        `Source: ${source}${sheetRow ? ` (sheet ${sheetRow.wid})` : ''}`,
        `Review: ${String(config.publicSiteUrl ?? '').replace(/\/$/, '')}/workers/claims`,
      ].join('\n')
      const telegram = telegramConfigFromRuntime(config)
      const telegramJobs = telegramConfigured(telegram)
        ? sendTelegramText(telegram, notifyText).catch(() => [])
        : Promise.resolve([])
      const rawEmails = String(
        config.workerClaimNotifyEmails || config.eventReminderEmails || '',
      )
        .split(',')
        .map((v: string) => v.trim())
        .filter((v: string) => v.includes('@'))
      const emails: string[] = []
      for (const candidate of rawEmails) {
        if (!(await isEmailBlockedForSend(event, candidate)).blocked) {
          emails.push(candidate)
        }
      }
      const mailJobs =
        emails.length > 0
          ? (async () => {
              const smtpHost = String(process.env.NUXT_SMTP_HOST ?? '')
              const smtpUser = String(process.env.NUXT_SMTP_USER ?? '')
              const smtpPassword = String(process.env.NUXT_SMTP_PASSWORD ?? '')
              if (!smtpHost || !smtpUser || !smtpPassword) return
              const nodemailer = await import('nodemailer')
              const transporter = nodemailer.default.createTransport({
                host: smtpHost,
                port: Number(process.env.NUXT_SMTP_PORT ?? 587),
                secure:
                  String(process.env.NUXT_SMTP_SECURE ?? 'false').toLowerCase() ===
                  'true',
                auth: { user: smtpUser, pass: smtpPassword },
              })
              await transporter.sendMail({
                from: String(
                  process.env.NUXT_TICKET_FROM ??
                    'YDD Lagos North <events@afcokearo.org>',
                ),
                to: emails.join(', '),
                subject: `New worker claim to review — ${form.surname.trim()}`,
                text: notifyText,
              })
            })().catch(() => undefined)
          : Promise.resolve(undefined)
      await Promise.allSettled([telegramJobs, mailJobs])
    } catch {
      // Notification is best-effort; the claim itself is already stored.
    }
    return {
      data: {
        id: created.data.id,
        status: 'pending' as const,
        matched,
        source,
        sheet_match: sheetRow
          ? {
              display_name: workerSheetDisplayName(sheetRow),
              branch: sheetRow.branch,
              roles: workerSheetRoles(sheetRow),
              occupation: sheetRow.occupation,
            }
          : null,
        headshot: headshotFile
          ? ('stored' as const)
          : headshotFailed
            ? ('failed' as const)
            : ('missing' as const),
      },
    }
  } catch (error) {
    // A simultaneous double-submit hits the unique key: return the winner.
    const replay = await directusFetch<{ data: Array<{ id: string; status: string }> }>(
      event,
      '/items/worker_claims',
      {
        accessToken: serverToken,
        query: {
          filter: { idempotency_key: { _eq: idempotencyKey } },
          fields: 'id,status',
          limit: 1,
        },
      },
    ).catch(() => null)
    if (replay?.data?.[0]) {
      return {
        data: {
          id: replay.data[0]!.id,
          status: replay.data[0]!.status,
          matched: personId !== null || sheetRow !== null,
          duplicate: true as const,
        },
      }
    }
    throw error
  }
})
