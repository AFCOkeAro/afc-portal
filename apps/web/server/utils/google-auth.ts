import { createSign } from 'node:crypto'

/**
 * Shared Google OAuth / service-account helper (Dec 2026).
 *
 * Drive can run in three modes:
 *  - OAuth refresh token (GOOGLE_OAUTH_* or GOOGLE_DRIVE_* overrides)
 *  - service account JSON (GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON, shared with
 *    the service account's email; read-only Drive scope)
 *  - API key only (GOOGLE_DRIVE_API_KEY) for link-public folders
 *  - no credentials: public link-shared folders still work via the public
 *    embedded folder view fallback in utils/google-drive.ts.
 *
 * Google Photos always needs an OAuth refresh token with the Photos
 * Library scope; service accounts cannot append to a personal library.
 */

export interface GoogleOAuthConfig {
  clientId: string
  clientSecret: string
  refreshToken: string
}

function env(name: string): string {
  return String(process.env[name] ?? '').trim()
}

export function googleOAuthConfig(kind: 'drive' | 'photos'): GoogleOAuthConfig | null {
  const prefix = kind === 'drive' ? 'GOOGLE_DRIVE' : 'GOOGLE_PHOTOS'
  const clientId = env(`${prefix}_CLIENT_ID`) || env('GOOGLE_OAUTH_CLIENT_ID')
  const clientSecret = env(`${prefix}_CLIENT_SECRET`) || env('GOOGLE_OAUTH_CLIENT_SECRET')
  const refreshToken = env(`${prefix}_REFRESH_TOKEN`) || env('GOOGLE_OAUTH_REFRESH_TOKEN')
  if (!clientId || !clientSecret || !refreshToken) return null
  return { clientId, clientSecret, refreshToken }
}

export function googleDriveApiKey(): string {
  return env('GOOGLE_DRIVE_API_KEY')
}

export function googleDriveServiceAccount(): {
  client_email: string
  private_key: string
} | null {
  const raw = env('GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON')
  if (!raw) return null
  try {
    const text = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')
    const parsed = JSON.parse(text) as {
      client_email?: string
      private_key?: string
    }
    if (!parsed.client_email || !parsed.private_key) return null
    return {
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
    }
  } catch {
    return null
  }
}

export function googleDriveMode():
  'oauth' | 'service_account' | 'api_key' | 'public_only' {
  if (googleOAuthConfig('drive')) return 'oauth'
  if (googleDriveServiceAccount()) return 'service_account'
  if (googleDriveApiKey()) return 'api_key'
  return 'public_only'
}

export function googlePhotosMissingEnv(): string[] {
  if (googleOAuthConfig('photos')) return []
  const missing: string[] = []
  if (!env('GOOGLE_PHOTOS_CLIENT_ID') && !env('GOOGLE_OAUTH_CLIENT_ID')) {
    missing.push('GOOGLE_OAUTH_CLIENT_ID')
  }
  if (!env('GOOGLE_PHOTOS_CLIENT_SECRET') && !env('GOOGLE_OAUTH_CLIENT_SECRET')) {
    missing.push('GOOGLE_OAUTH_CLIENT_SECRET')
  }
  if (!env('GOOGLE_PHOTOS_REFRESH_TOKEN') && !env('GOOGLE_OAUTH_REFRESH_TOKEN')) {
    missing.push('GOOGLE_OAUTH_REFRESH_TOKEN')
  }
  return missing
}

export function googlePhotosConfigured(): boolean {
  return googlePhotosMissingEnv().length === 0
}

export function googleIntegrationStatus(): {
  drive: { configured: boolean; mode: ReturnType<typeof googleDriveMode> }
  photos: { configured: boolean; missing: string[] }
} {
  const mode = googleDriveMode()
  return {
    drive: { configured: mode !== 'public_only', mode },
    photos: {
      configured: googlePhotosConfigured(),
      missing: googlePhotosMissingEnv(),
    },
  }
}

const tokenCache = new Map<string, { token: string; expiresAt: number }>()

async function exchangeOAuth(config: GoogleOAuthConfig, kind: string): Promise<string> {
  const cached = tokenCache.get(kind)
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string
    expires_in?: number
    error?: string
    error_description?: string
  }
  if (!response.ok || !data.access_token) {
    throw createError({
      statusCode: 502,
      statusMessage: `Google OAuth failed: ${data.error_description ?? data.error ?? 'no access token'}`,
      data: { code: 'google_oauth_failed' },
    })
  }
  const token = data.access_token
  tokenCache.set(kind, {
    token,
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in ?? 3600)) * 1000,
  })
  return token
}

async function exchangeServiceAccount(
  account: { client_email: string; private_key: string },
  kind: string,
  scope: string,
): Promise<string> {
  const cached = tokenCache.get(kind)
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token
  const now = Math.floor(Date.now() / 1000)
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString(
    'base64url',
  )
  const claim = Buffer.from(
    JSON.stringify({
      iss: account.client_email,
      scope,
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  ).toString('base64url')
  const unsigned = `${header}.${claim}`
  const signature = createSign('RSA-SHA256')
    .update(unsigned)
    .sign(account.private_key, 'base64url')
  const assertion = `${unsigned}.${signature}`
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string
    expires_in?: number
    error_description?: string
  }
  if (!response.ok || !data.access_token) {
    throw createError({
      statusCode: 502,
      statusMessage: `Google service account auth failed: ${data.error_description ?? 'no access token'}`,
      data: { code: 'google_service_account_failed' },
    })
  }
  const token = data.access_token
  tokenCache.set(kind, {
    token,
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in ?? 3600)) * 1000,
  })
  return token
}

/** Access token for Drive or Photos (null when no bearer credentials exist). */
export async function googleAccessToken(
  kind: 'drive' | 'photos',
): Promise<string | null> {
  const oauth = googleOAuthConfig(kind)
  if (oauth) return exchangeOAuth(oauth, `oauth:${kind}`)
  if (kind === 'drive') {
    const account = googleDriveServiceAccount()
    if (account) {
      return exchangeServiceAccount(
        account,
        'sa:drive',
        'https://www.googleapis.com/auth/drive.readonly',
      )
    }
  }
  return null
}

export function _clearGoogleTokenCacheForTest(): void {
  tokenCache.clear()
}
