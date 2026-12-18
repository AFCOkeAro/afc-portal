export const PHOTO_ENTITY_TYPES = [
  'church_quarterly_report',
  'youth_monthly_report',
  'youth_special_program',
  'event',
] as const

export type PhotoEntityType = (typeof PHOTO_ENTITY_TYPES)[number]

export const DRIVE_LIBRARY_MODULES = [
  { key: 'youth', label: 'Youth' },
  { key: 'church_office', label: 'Church Office' },
  { key: 'worship', label: 'Worship' },
  { key: 'events', label: 'Programs' },
  { key: 'welfare', label: 'Welfare' },
  { key: 'finance', label: 'Finance' },
  { key: 'outreach', label: 'Outreach' },
  { key: 'admin', label: 'Admin' },
  { key: 'general', label: 'General' },
] as const

export type DriveLibraryModule = (typeof DRIVE_LIBRARY_MODULES)[number]['key']

export function driveModuleLabel(key: string): string {
  return (
    DRIVE_LIBRARY_MODULES.find((module) => module.key === key)?.label ??
    key.replaceAll('_', ' ')
  )
}

/** Extract a Google Drive folder id from a URL or accept a raw id. */
export function parseDriveFolderId(value: string): string | null {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return null
  const folder = /\/folders\/([A-Za-z0-9_-]{8,})/.exec(trimmed)
  if (folder?.[1]) return folder[1]
  const idParam = /[?&]id=([A-Za-z0-9_-]{8,})/.exec(trimmed)
  if (idParam?.[1]) return idParam[1]
  if (/^[A-Za-z0-9_-]{8,}$/.test(trimmed)) return trimmed
  return null
}
