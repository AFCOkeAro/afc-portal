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

export const DRIVE_AUDIENCES = [
  { key: 'all_staff', label: 'All staff', hint: 'Everyone with portal access' },
  { key: 'pastors', label: 'Pastors', hint: 'Worker role Pastor or branch pastor' },
  {
    key: 'youth_officers',
    label: 'All Youth Officers',
    hint: 'Any active youth officer',
  },
  {
    key: 'youth_leaders',
    label: 'Youth Leaders',
    hint: 'Youth Leader / Youth Head officers and youth leaders',
  },
  { key: 'youth_heads', label: 'Youth Heads', hint: 'Active Youth Head officers' },
  {
    key: 'zonal_officers',
    label: 'Zonal Officers',
    hint: 'Zone-level youth officers and zonal officers',
  },
  {
    key: 'department_leaders',
    label: 'Department Leaders',
    hint: 'Department leaders and department_leader staff',
  },
  { key: 'area_admins', label: 'Area Admins', hint: 'Area administrators' },
  { key: 'zone_admins', label: 'Zone Admins', hint: 'Zone administrators' },
  { key: 'branch_admins', label: 'Branch Admins', hint: 'Branch administrators' },
  { key: 'volunteers', label: 'Volunteers', hint: 'Volunteer staff role' },
] as const

export type DriveAudience = (typeof DRIVE_AUDIENCES)[number]['key']

export function driveAudienceLabel(key: string): string {
  return DRIVE_AUDIENCES.find((audience) => audience.key === key)?.label ?? key
}

export const DRIVE_ACCESS_MODES = [
  {
    key: 'private',
    label: 'Private',
    hint: 'Only area administrators who manage Documents can open this folder.',
  },
  {
    key: 'role_based',
    label: 'Role based',
    hint: 'Visible only to the selected roles/audiences below.',
  },
] as const

export type DriveAccessMode = (typeof DRIVE_ACCESS_MODES)[number]['key']

export function driveAccessModeLabel(key: string): string {
  return DRIVE_ACCESS_MODES.find((mode) => mode.key === key)?.label ?? key
}
