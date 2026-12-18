import type { H3Event } from 'h3'
import { googleAccessToken, googleDriveApiKey, googleDriveMode } from './google-auth'

export type DriveEntryKind =
  | 'folder'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'pdf'
  | 'image'
  | 'video'
  | 'audio'
  | 'archive'
  | 'other'

export interface DriveEntry {
  id: string
  name: string
  kind: DriveEntryKind
  is_folder: boolean
  mime_type: string | null
  modified: string | null
  size: number | null
  google_url: string | null
  view_url: string | null
  download_url: string | null
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
}

function kindFromMime(mime: string, name: string): DriveEntryKind {
  if (mime === 'application/vnd.google-apps.folder') return 'folder'
  if (mime === 'application/vnd.google-apps.document') return 'document'
  if (mime === 'application/vnd.google-apps.spreadsheet') return 'spreadsheet'
  if (mime === 'application/vnd.google-apps.presentation') return 'presentation'
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf'
  if (/zip|rar|7z|tar/.test(mime) || /\.(zip|rar|7z)$/i.test(name)) return 'archive'
  return 'other'
}

function kindFromUrl(url: string): DriveEntryKind {
  if (url.includes('/drive/folders/')) return 'folder'
  if (url.includes('docs.google.com/document/')) return 'document'
  if (url.includes('docs.google.com/spreadsheets/')) return 'spreadsheet'
  if (url.includes('docs.google.com/presentation/')) return 'presentation'
  if (url.includes('docs.google.com/drawings/')) return 'image'
  if (/\.pdf($|\?)/i.test(url)) return 'pdf'
  if (/\.(jpe?g|png|gif|webp|heic)($|\?)/i.test(url)) return 'image'
  if (/\.(mp4|mov|webm)($|\?)/i.test(url)) return 'video'
  if (/\.(mp3|m4a|wav|ogg)($|\?)/i.test(url)) return 'audio'
  if (/\.(zip|rar|7z)($|\?)/i.test(url)) return 'archive'
  return 'other'
}

function driveLinks(
  id: string,
  name: string,
  kind: DriveEntryKind,
): {
  view_url: string | null
  download_url: string | null
} {
  if (kind === 'folder') return { view_url: null, download_url: null }
  const base = `/api/drive/file/${encodeURIComponent(id)}`
  const params = `kind=${encodeURIComponent(kind)}&name=${encodeURIComponent(name)}`
  return {
    view_url: `${base}?mode=view&${params}`,
    download_url: `${base}?mode=download&${params}`,
  }
}

async function googleFetch(
  url: string,
  token: string | null,
  apiKey: string,
): Promise<Response> {
  const target = new URL(url)
  if (!token && apiKey) target.searchParams.set('key', apiKey)
  return fetch(target, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    redirect: 'follow',
  })
}

async function listViaDriveApi(folderId: string): Promise<DriveEntry[]> {
  const token = await googleAccessToken('drive')
  const apiKey = googleDriveApiKey()
  if (!token && !apiKey) throw new Error('drive_not_configured')
  const params = new URLSearchParams({
    q: `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`,
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
    orderBy: 'folder,name',
    pageSize: '1000',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  })
  const response = await googleFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    token,
    apiKey,
  )
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw createError({
      statusCode: response.status === 404 ? 404 : 502,
      statusMessage: `Google Drive list failed (${response.status})${detail ? `: ${detail.slice(0, 160)}` : ''}`,
      data: { code: 'drive_list_failed' },
    })
  }
  const data = (await response.json()) as {
    files?: Array<{
      id?: string
      name?: string
      mimeType?: string
      size?: string
      modifiedTime?: string
      webViewLink?: string
    }>
  }
  return (data.files ?? []).map((file) => {
    const id = String(file.id ?? '')
    const name = String(file.name ?? 'Untitled')
    const mime = String(file.mimeType ?? '')
    const kind = kindFromMime(mime, name)
    const links = driveLinks(id, name, kind)
    return {
      id,
      name,
      kind,
      is_folder: kind === 'folder',
      mime_type: mime || null,
      modified: file.modifiedTime ?? null,
      size: file.size ? Number(file.size) : null,
      google_url: file.webViewLink ?? null,
      ...links,
    }
  })
}

function parsePublicFolderHtml(html: string): DriveEntry[] {
  const chunks = html.split('<div class="flip-entry"').slice(1)
  const entries: DriveEntry[] = []
  for (const chunk of chunks) {
    const idMatch = /id="entry-([^"]+)"/.exec(chunk)
    const hrefMatch = /<a href="([^"]+)"/.exec(chunk)
    const titleMatch = /<div class="flip-entry-title">([\s\S]*?)<\/div>/.exec(chunk)
    if (!idMatch?.[1] || !hrefMatch?.[1] || !titleMatch?.[1]) continue
    const id = idMatch[1]
    const href = decodeHtml(hrefMatch[1])
    const name = decodeHtml(titleMatch[1].replace(/<[^>]+>/g, '')).trim()
    const modifiedMatch =
      /<div class="flip-entry-last-modified"><div>([\s\S]*?)<\/div>/.exec(chunk)
    const kind = kindFromUrl(href)
    const links = driveLinks(id, name, kind)
    entries.push({
      id,
      name,
      kind,
      is_folder: kind === 'folder',
      mime_type: null,
      modified: modifiedMatch?.[1]
        ? decodeHtml(modifiedMatch[1].replace(/<[^>]+>/g, '')).trim()
        : null,
      size: null,
      google_url: href,
      ...links,
    })
  }
  return entries
}

async function listViaPublicFolder(folderId: string): Promise<DriveEntry[]> {
  const response = await fetch(
    `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`,
    {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; AFC-Portal/1.0)' },
      redirect: 'follow',
    },
  )
  if (!response.ok) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That Google Drive folder is not accessible',
      data: { code: 'drive_folder_unavailable' },
    })
  }
  const html = await response.text()
  if (html.includes('Sign in') && !html.includes('flip-entry')) {
    throw createError({
      statusCode: 403,
      statusMessage:
        'That Google Drive folder is private. Share it with the service account or configure Google Drive credentials.',
      data: { code: 'drive_folder_private' },
    })
  }
  return parsePublicFolderHtml(html)
}

export async function listDriveFolder(folderId: string): Promise<{
  folder_id: string
  entries: DriveEntry[]
  source: 'drive_api' | 'public_folder'
  drive_mode: ReturnType<typeof googleDriveMode>
}> {
  const mode = googleDriveMode()
  if (mode !== 'public_only') {
    try {
      const entries = await listViaDriveApi(folderId)
      return { folder_id: folderId, entries, source: 'drive_api', drive_mode: mode }
    } catch (error) {
      if (mode === 'oauth' || mode === 'service_account') {
        // Credentials exist but Drive refused (private/permission issue).
        throw error
      }
      // API-key mode: fall back to the public folder view if the API key
      // is restricted to other APIs or the folder is link-public.
    }
  }
  const entries = await listViaPublicFolder(folderId)
  return { folder_id: folderId, entries, source: 'public_folder', drive_mode: mode }
}

function publicExportTarget(
  id: string,
  kind: DriveEntryKind,
  mode: 'view' | 'download',
): { url: string; mime: string; extension: string } {
  if (kind === 'document') {
    return {
      url: `https://docs.google.com/document/d/${encodeURIComponent(id)}/export?format=pdf`,
      mime: 'application/pdf',
      extension: 'pdf',
    }
  }
  if (kind === 'spreadsheet') {
    if (mode === 'view') {
      return {
        url: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=pdf`,
        mime: 'application/pdf',
        extension: 'pdf',
      }
    }
    return {
      url: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=xlsx`,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: 'xlsx',
    }
  }
  if (kind === 'presentation') {
    return {
      url: `https://docs.google.com/presentation/d/${encodeURIComponent(id)}/export/pdf`,
      mime: 'application/pdf',
      extension: 'pdf',
    }
  }
  if (kind === 'image' && /drawings/.test(id)) {
    return {
      url: `https://docs.google.com/drawings/d/${encodeURIComponent(id)}/export/png`,
      mime: 'image/png',
      extension: 'png',
    }
  }
  return {
    url: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`,
    mime: 'application/octet-stream',
    extension: '',
  }
}

function safeFilename(name: string, extension: string): string {
  const base = name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'document'
  if (!extension) return base
  return base.toLowerCase().endsWith(`.${extension}`) ? base : `${base}.${extension}`
}

function inlineSafe(mime: string): boolean {
  return (
    mime === 'application/pdf' ||
    mime.startsWith('image/') ||
    mime.startsWith('text/') ||
    mime.startsWith('audio/') ||
    mime.startsWith('video/')
  )
}

export async function proxyDriveFile(
  event: H3Event,
  id: string,
  options: {
    mode: 'view' | 'download'
    kind?: string
    name?: string
  },
): Promise<{ body: Buffer; mime: string; filename: string; inline: boolean }> {
  const mode = googleDriveMode()
  const token =
    mode === 'oauth' || mode === 'service_account'
      ? await googleAccessToken('drive')
      : null
  const apiKey = googleDriveApiKey()
  const kindQuery = options.kind as DriveEntryKind | undefined
  const nameQuery = options.name?.trim() || 'document'

  if (mode !== 'public_only') {
    const metaParams = new URLSearchParams({
      fields: 'id,name,mimeType',
      supportsAllDrives: 'true',
    })
    const metaResponse = await googleFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?${metaParams.toString()}`,
      token,
      apiKey,
    )
    if (metaResponse.ok) {
      const meta = (await metaResponse.json()) as {
        name?: string
        mimeType?: string
      }
      const name = String(meta.name ?? nameQuery)
      const mime = String(meta.mimeType ?? '')
      let url: string
      let responseMime = mime
      let extension = ''
      if (mime.startsWith('application/vnd.google-apps.')) {
        let exportMime = 'application/pdf'
        if (mime === 'application/vnd.google-apps.spreadsheet') {
          exportMime =
            options.mode === 'download'
              ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              : 'application/pdf'
          extension = options.mode === 'download' ? 'xlsx' : 'pdf'
        } else if (mime === 'application/vnd.google-apps.drawing') {
          exportMime = 'image/png'
          extension = 'png'
        } else if (mime === 'application/vnd.google-apps.document') {
          exportMime = 'application/pdf'
          extension = 'pdf'
        } else if (mime === 'application/vnd.google-apps.presentation') {
          exportMime = 'application/pdf'
          extension = 'pdf'
        } else {
          extension = 'pdf'
        }
        const exportParams = new URLSearchParams({ mimeType: exportMime })
        url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?${exportParams.toString()}`
        responseMime = exportMime
      } else {
        url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`
      }
      const fileResponse = await googleFetch(url, token, apiKey)
      if (fileResponse.ok) {
        const body = Buffer.from(await fileResponse.arrayBuffer())
        const filename = safeFilename(name, extension)
        return {
          body,
          mime: responseMime || 'application/octet-stream',
          filename,
          inline: options.mode === 'view' && inlineSafe(responseMime),
        }
      }
    }
    if (mode === 'oauth' || mode === 'service_account') {
      throw createError({
        statusCode: 404,
        statusMessage:
          'That Google Drive file was not found or is not shared with the portal',
        data: { code: 'drive_file_unavailable' },
      })
    }
  }

  // Public folder fallback (no server credentials): use export/uc endpoints.
  const kind: DriveEntryKind =
    kindQuery && kindQuery !== 'folder' ? kindQuery : kindFromUrl(nameQuery)
  if (kind === 'folder') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Folders cannot be downloaded directly',
      data: { code: 'drive_folder_not_file' },
    })
  }
  const target = publicExportTarget(id, kind, options.mode)
  const response = await fetch(target.url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; AFC-Portal/1.0)' },
    redirect: 'follow',
  })
  if (!response.ok) {
    throw createError({
      statusCode: response.status === 404 ? 404 : 502,
      statusMessage: 'That Google Drive file could not be downloaded',
      data: { code: 'drive_file_unavailable' },
    })
  }
  const body = Buffer.from(await response.arrayBuffer())
  const contentType = response.headers.get('content-type') || target.mime
  const disposition = response.headers.get('content-disposition') ?? ''
  const filenameMatch = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(disposition)
  const filename = safeFilename(
    filenameMatch?.[1]
      ? decodeURIComponent(filenameMatch[1].replace(/"/g, ''))
      : nameQuery,
    target.extension,
  )
  return {
    body,
    mime: contentType.split(';')[0] || target.mime,
    filename,
    inline:
      options.mode === 'view' && inlineSafe(contentType.split(';')[0] || target.mime),
  }
}
