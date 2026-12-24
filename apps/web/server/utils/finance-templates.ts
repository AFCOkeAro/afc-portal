import type { H3Event } from 'h3'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'

export const WEEKLY_BUDGET_HEADS: ReadonlyArray<{ head: string; accountName: string }> = [
  { head: 'LAND', accountName: 'Land' },
  { head: 'BUILDINGS', accountName: 'Building' },
  { head: 'CHURCH FURNITURE & FITTINGS', accountName: 'Funiture & Fittings' },
  { head: 'MOTOR VEHICLES', accountName: 'Motor Vehicles' },
  { head: 'GENERATORS', accountName: 'Generator' },
  { head: 'PLANT & MACHINERY', accountName: 'Generator' },
  { head: 'AIRCONDITIONERS', accountName: 'Airconditioners' },
  { head: 'INVERTERS', accountName: 'Inverters' },
  { head: 'FRIDGES', accountName: 'Fridges' },
  { head: 'DESKTOPS', accountName: 'Computer System' },
  { head: 'LAPTOPS', accountName: 'Computer System' },
  { head: 'PRINTERS', accountName: 'Computer System' },
  { head: 'MUSICAL INSTRUMENTS-WORSHIP', accountName: 'Musical Instruments' },
  { head: 'ELECTRONICS GADGETS', accountName: 'Electronics Gadget' },
  { head: 'FEEDING OF WORKERS', accountName: 'Full-Time Workers Expenses' },
  { head: 'COT / BANK CHARGES', accountName: 'COT/ Bank Charges' },
  {
    head: 'FUEL & LUBRICANTS  (DIESEL)BR',
    accountName: 'Fuel & Lubricant (DIESEL)- Generator',
  },
  { head: 'FUEL & LUBRICANTS (PMS)BR', accountName: 'Fuel & Lubricant (PMS)- Vehicle' },
  {
    head: 'FUEL & LUBRICANTS (LUBRICANTS)BR',
    accountName: 'Fuel & Lubricant (DIESEL)- Generator',
  },
  {
    head: 'FUEL & LUBRICANTS  (KEROSINE)BR',
    accountName: 'Fuel & Lubricant (DIESEL)- Generator',
  },
  { head: 'INTERNET & ACCESORIES EXPS', accountName: 'Internet & Accessories' },
  {
    head: 'MOTOR VEHICLE LICENCING & DOCUMENT RENEWALS',
    accountName: 'Licences, Permits & Others',
  },
  { head: 'STATIONERIES', accountName: 'Stationery/ Books e.t.c' },
  { head: 'STIPENDS', accountName: 'Salaries & Wages' },
  { head: 'REPAIRS-GENERATORS', accountName: 'Repairs - Generator' },
  { head: 'REPAIRS - ELECTRICALS', accountName: 'Repairs- Electricals' },
  { head: 'REPAIRS-MUSICAL INSTRUMENTS', accountName: 'Repairs- Musical Instruments' },
  { head: 'R & M - MOTOR VECHICLES', accountName: 'Repairs - Motor Vehicle' },
  { head: 'REPAIRS-BUILDINGS', accountName: 'Repairs - Building' },
  { head: 'REPAIRS-FURN. & FITT.', accountName: 'Repairs -Furniture & Fittings' },
  { head: 'REPAIRS-ELECTRONICS', accountName: 'Repairs- Electronics' },
  { head: 'CLEANING & SANITATION', accountName: 'Cleaning & Sanitation' },
  { head: 'SECURITY EXPENSES', accountName: 'Security Expenses' },
  { head: 'TRAVELING EXPENSES - LOCAL', accountName: 'Travelling Expenses' },
  { head: 'ELECTRICITY', accountName: 'Electricity' },
  { head: 'WORKERS WELFARE', accountName: 'Workers Welfare' },
  { head: 'CHARITY', accountName: 'Charity' },
  { head: 'LOAN REPAYMENT', accountName: 'Loan Repayment' },
  { head: 'SPECIAL DAYS PROGRAMMES', accountName: 'Special day programmes' },
  { head: 'REVIVAL& A.V.S RETREAT', accountName: 'Revivals & A.V.S Retreat' },
  {
    head: 'CAMP MEETING -GENERAL EXPENSES',
    accountName: 'Camp Meeting - General Expenses',
  },
  { head: 'INTERNATIONAL YOUTH CAMP- IYC', accountName: 'International Youth Camp- IYC' },
  {
    head: 'AFCF - APOSTOLIC FAITH CAMPUS FELLOWSHIP',
    accountName: 'Other Youth Program',
  },
  { head: 'OTHER YOUTH PROGRAMS', accountName: 'Other Youth Program' },
  {
    head: 'MISSIONARY FUND CONT.',
    accountName: 'Branch 10% Missionary Transferred to Area',
  },
  { head: 'PROJECT INTERVENTION', accountName: 'Branch 10% Intervention Funds' },
]

export const CASH_CERT_DENOMINATIONS = [1000, 500, 200, 100, 50, 20, 10, 5]
export const CASH_CERT_OTHER_CATEGORIES = [
  'project',
  'retreat',
  'special_program',
  'bus',
  'father_day',
  'mother_day',
  'camp_meeting',
  'new_month',
  'others',
] as const

export async function adminFetch<T>(
  event: H3Event,
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
    query?: Record<string, unknown>
    body?: unknown
  } = {},
): Promise<T> {
  const token = await directusAdminToken(event)
  return directusFetch<T>(event, path, {
    method: options.method ?? 'GET',
    accessToken: token,
    query: options.query,
    body: options.body,
  })
}

export function normalName(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export function weekSunday(month: string, weekNo: number): string {
  const [year, monthNo] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year!, monthNo! - 1, 1))
  const offset = (7 - first.getUTCDay()) % 7
  const date = new Date(
    Date.UTC(year!, monthNo! - 1, 1 + offset + (Math.max(1, weekNo) - 1) * 7),
  )
  return date.toISOString().slice(0, 10)
}

export function monthKeyOf(value: unknown): string {
  const raw = String(value ?? '')
  return /^\d{4}-\d{2}/.test(raw) ? raw.slice(0, 7) : ''
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>
  return {}
}

export function sumNumbers(values: Iterable<unknown>): number {
  let total = 0
  for (const value of values) total += Number(value ?? 0) || 0
  return Math.round((total + Number.EPSILON) * 100) / 100
}
