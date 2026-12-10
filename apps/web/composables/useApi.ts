/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ApiError } from '@afc/shared'

/**
 * `useApi` — the one place the portal talks to its own server.
 *
 * WHY THIS EXISTS (data-model §13 rule 5): "keep a thin `useApi` that
 * centralises base URL, auth, and error handling — swapping from Directus REST
 * to another gateway is configuration there, not a UI rewrite."
 *
 * The split is deliberate and worth knowing before you change it:
 *
 *   - Browser → `useApi` → a named server route under `/api/*`. The browser
 *     never receives the Directus credential (repo-plan §6) and cannot ask the
 *     server for an arbitrary collection: the server routes name the operations
 *     they expose. There is no generic `/api/directus/<collection>` proxy, and
 *     adding one would hand the browser whatever its session token can reach.
 *
 *   - Server route → `server/utils/directus.ts` → Directus. That file is the
 *     single reader of `runtimeConfig.directusUrl`, so a change of base URL or
 *     of governance layer is one edit in one file.
 */

/** A failed API call, normalised so callers branch on `code`, not on prose. */
export class ApiRequestError extends Error {
  readonly code: string
  readonly status: number
  readonly fields: Record<string, string>

  constructor(status: number, body: Partial<ApiError['error']> | null) {
    super(body?.message ?? `Request failed with status ${status}`)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = body?.code ?? 'unknown_error'
    this.fields = body?.fields ?? {}
  }
}

export interface ApiRequestOptions {
  query?: Record<string, unknown>
  body?: unknown
  /** Send to the Directus-facing server routes instead of the portal's own. */
  headers?: Record<string, string>
  /** Do not raise on a non-2xx response; the caller handles the body. */
  tolerateError?: boolean
}

export function useApi() {
  const config = useRuntimeConfig()

  // `useRequestFetch` forwards the incoming request's cookies during SSR, so a
  // server-rendered page is authorised exactly as the browser would be. Plain
  // `$fetch` on the server would send no cookie and every SSR request would
  // look like a logged-out visitor.
  const request = useRequestFetch()

  async function call<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    options: ApiRequestOptions = {},
    retried = false,
  ): Promise<T> {
    try {
      // The cast is confined to this call. `useRequestFetch` is typed against the
      // typed routes; `/api/*` routes do declare their return types, but the
      // generic here is chosen by the caller and cannot be reconciled with that
      // inference.
      return (await (request as any)(path, {
        method,
        query: options.query,
        body: options.body as Record<string, unknown> | undefined,
        headers: options.headers,
        // Server routes set their own status codes, including the 4xx that carry
        // a field-level message the form needs to show next to an input.
        ignoreResponseError: options.tolerateError === true,
      })) as T
    } catch (cause) {
      if (!retried && readStatus(cause) === 401) {
        // A 401 can be transient: the portal session cookie is sealed and
        // stateless, so a request dispatched with a just-rotated cookie fails
        // even though a parallel request already refreshed the session
        // server-side and resealed the cookie (see
        // server/utils/directus.ts requestWithRefresh). Retry once — the
        // browser sends the latest cookie, which carries the fresh tokens —
        // and only treat a second 401 as a real sign-out.
        // Safe for every method: server routes authenticate (requireSession /
        // getPortalScope) before any side effect, so a 401 means nothing
        // executed and the retry cannot double-apply.
        await new Promise((resolve) => setTimeout(resolve, 300))
        return call<T>(method, path, options, true)
      }
      throw toApiRequestError(cause, method, path)
    }
  }

  return {
    /**
     * Browser-visible Directus URL. Read-only display use — file links, the
     * public event URL. Data access goes through the server routes.
     */
    directusUrl: config.public.directusUrl as string,
    appName: config.public.appName as string,
    get: <T>(path: string, options?: ApiRequestOptions) => call<T>('GET', path, options),
    post: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
      call<T>('POST', path, { ...options, body }),
    put: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
      call<T>('PUT', path, { ...options, body }),
    patch: <T>(path: string, body?: unknown, options?: ApiRequestOptions) =>
      call<T>('PATCH', path, { ...options, body }),
    remove: <T>(path: string, options?: ApiRequestOptions) =>
      call<T>('DELETE', path, options),
  }
}

/** Friendly copy for server error codes the UI may show. Unknown codes
 *  and raw server text never render verbatim: staff see the action (retry /
 *  sign in / contact the office), never a stack, SQL fragment or policy
 *  name. Add codes here as surfaces need them — never inline strings. */
export const ERROR_COPY: Record<string, string> = {
  not_found: 'That record was not found in your scope.',
  messaging_unavailable: 'The messaging service is not configured. Try again later.',
  not_failed: 'Only failed sends can be retried.',
  resend_not_supported: 'Only ticket sends can be retried from history.',
  no_matching_registration: 'No matching event registration to resend to.',
  registration_cancelled: 'The registration is no longer active.',
  opted_out: 'This contact has opted out since the send failed.',
  already_sent: 'The ticket has been sent since the failure.',
  validation_error: 'Some fields need attention — check the form and try again.',
  unauthorized: 'You are not signed in. Please sign in and try again.',
  login_rate_limited: 'Too many login attempts. Try again shortly.',
  store_unavailable: 'The register is temporarily unavailable. Try again shortly.',
}

function friendlyMessage(code: string | undefined, fallback: string): string {
  if (code && ERROR_COPY[code]) return ERROR_COPY[code]!
  // Fallback is a staff-safe generic, never the raw server text.
  return fallback
}

function readStatus(cause: unknown): number {
  return (cause as { response?: { status?: number } })?.response?.status ?? 0
}

function errorCodeOf(body: unknown): string | undefined {
  const data =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>).data
      : undefined
  const code =
    data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>).code
      : undefined
  return typeof code === 'string' ? code : undefined
}

export function toApiRequestError(cause: unknown, method: string, path: string): Error {
  if (cause instanceof ApiRequestError) return cause

  const response = (cause as { response?: { status?: number; _data?: unknown } })
    ?.response
  const status = response?.status ?? 0
  // Nitro serialises `createError({ statusMessage, data })` as
  // `{ statusCode, statusMessage, data: { code, fields } }`. Reading `_data`
  // directly therefore missed both the `code` and the human message, and every
  // server 4xx/5xx was reported as "POST /path failed (400)". Unwrap the
  // envelope and carry `statusMessage` through as the message.
  const body = response?._data as
    { statusMessage?: string; message?: string; data?: unknown } | undefined
  const nested =
    body?.data && typeof body.data === 'object' && !Array.isArray(body.data)
      ? (body.data as Record<string, unknown>)
      : undefined
  const data: Partial<ApiError['error']> | undefined = body
    ? ({
        ...(nested ?? {}),
        message:
          (typeof nested?.message === 'string' ? nested.message : undefined) ??
          (typeof body.statusMessage === 'string' ? body.statusMessage : undefined) ??
          (typeof body.message === 'string' ? body.message : undefined),
      } as Partial<ApiError['error']>)
    : undefined

  if (status === 401) {
    // AFC-1452: the blanket rewrite here used to mask EVERY 401 — including
    // the login route's own "Email address or password is incorrect" and the
    // member-login failures — so a first-time sign-in error read as
    // "Your session has ended", a sentence that is nonsense for someone who
    // never had a session. The server's own statusMessage is the honest
    // answer (requireSession says "Sign in to continue"; the login and OTP
    // routes name what failed); the blanket is now only the fallback for a
    // 401 that carries no message at all.
    const serverMessage =
      (typeof body?.statusMessage === 'string' && body.statusMessage) ||
      (typeof body?.message === 'string' && body.message) ||
      (typeof nested?.message === 'string' && nested.message) ||
      ''
    return new ApiRequestError(401, {
      ...(nested ?? {}),
      code:
        nested && typeof nested.code === 'string' && nested.code.length > 0
          ? nested.code
          : 'unauthenticated',
      message: serverMessage || 'Your session has ended. Sign in again.',
    })
  }
  if (status === 403) {
    // Surface the server's own code (e.g. directus_forbidden vs forbidden)
    // so the next trace names the layer that refused. Fall back to the
    // generic portal code only when the body carries none.
    if (
      data &&
      typeof data === 'object' &&
      'code' in data &&
      typeof data.code === 'string' &&
      data.code.length > 0
    ) {
      return new ApiRequestError(status, data)
    }
    return new ApiRequestError(403, {
      code: 'forbidden',
      message: 'You do not have access to that.',
    })
  }
  if (data && typeof data === 'object' && 'code' in data) {
    return new ApiRequestError(status, data)
  }
  // A network failure or a 5xx from an unbuilt route. Keep the method and
  // path in the log (diagnosable), but the user-facing message is generic —
  // raw 5xx text can carry stack, SQL or policy detail.
  return new ApiRequestError(status, {
    code: status === 0 ? 'network_error' : 'server_error',
    message:
      status === 0
        ? 'No response from the server. Check your connection and try again.'
        : 'Something went wrong on our side. Try again — the office has been notified.',
  })
}

/** Staff-safe message for a caught API error. Known codes render friendly
 *  copy; unknown or verbose server text collapses to a generic line. */
export function displayMessage(
  cause: unknown,
  fallback = 'Something went wrong. Try again.',
): string {
  const error = cause as {
    message?: string
    code?: string
    error?: { code?: string }
  } | null
  const code = error?.code ?? error?.error?.code
  return friendlyMessage(code, fallback)
}
