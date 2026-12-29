import type { PortalScope } from './portal'
import { can } from './portal'

export const CHURCH_QUARTERLY_TEXT_FIELDS = [
  'worship_activities',
  'special_programs',
  'outreach_evangelism',
  'welfare_followup',
  'member_care',
  'infrastructure_status',
  'ongoing_projects',
  'recent_projects',
  'challenges',
  'next_quarter_plan',
  'testimony',
  'other_notes',
] as const

/** Current quarter in Africa/Lagos (YYYY-Q1..Q4). */
export function currentChurchQuarter(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(date)
  const year = Number(parts.find((part) => part.type === 'year')?.value)
  const month = Number(parts.find((part) => part.type === 'month')?.value)
  const safeMonth = Number.isFinite(month) && month >= 1 && month <= 12 ? month : 1
  return `${Number.isFinite(year) ? year : new Date().getUTCFullYear()}-Q${Math.floor((safeMonth - 1) / 3) + 1}`
}

export function canSubmitChurchReports(scope: PortalScope): boolean {
  return (
    can(scope, 'events', 'create') ||
    can(scope, 'events', 'update') ||
    can(scope, 'youth_profiles', 'create') ||
    can(scope, 'youth_profiles', 'update')
  )
}
