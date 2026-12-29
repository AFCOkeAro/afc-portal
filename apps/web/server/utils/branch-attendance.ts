import { createHash, randomInt } from 'node:crypto'
import type { H3Event } from 'h3'
import { z } from 'zod'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'

/**
 * Branch attendance kiosk (AFC-1403 board batch).
 *
 * A branch pastor receives a short secret code on WhatsApp. The public kiosk
 * exchanges that code for the branch's Sunday/special service and records the
 * headcounts without a portal login. The database stores only the SHA-256 of
 * the code, so a read of `branch_attendance_codes` cannot be replayed as a
 * link.
 *
 * The code is bound to one service date and type: the kiosk cannot be used to
 * rewrite an older week or a different branch. It expires after 14 days so a
 * leaked screenshot does not stay useful.
 */

/** No 0/O/1/I: the code is read from a WhatsApp message and typed on a tablet. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // skylos: ignore[SKY-S101] human-readable code alphabet, not a secret
export const KIOSK_CODE_LENGTH = 10

export function normalizeKioskCode(value: unknown): string {
  return String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 32)
}

export function generateKioskCode(): string {
  let code = ''
  for (let index = 0; index < KIOSK_CODE_LENGTH; index += 1) {
    code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)]
  }
  return code
}

export function hashKioskCode(value: unknown): string {
  return createHash('sha256').update(normalizeKioskCode(value)).digest('hex')
}

export function kioskLink(baseUrl: string, code: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '')
  return `${base}/attendance/record?code=${encodeURIComponent(code)}`
}

export const branchAttendanceSubmissionSchema = z.object({
  code: z.string().trim().min(4).max(64),
  men: z.coerce.number().int().min(0).max(100_000),
  women: z.coerce.number().int().min(0).max(100_000),
  children: z.coerce.number().int().min(0).max(100_000),
  teens: z.coerce.number().int().min(0).max(100_000),
  youth: z.coerce.number().int().min(0).max(100_000),
  newcomers_male: z.coerce.number().int().min(0).max(100_000),
  newcomers_female: z.coerce.number().int().min(0).max(100_000),
})

export type BranchAttendanceSubmission = z.infer<typeof branchAttendanceSubmissionSchema>

export interface KioskCodeRow {
  id: string
  branch: string
  service_date: string
  service_kind: 'sunday' | 'special'
  expires_at: string
  use_count: number
  sent_at: string | null
}

interface DirectusList<T> {
  data: T[]
}

export async function findKioskCode(
  event: H3Event,
  code: string,
): Promise<KioskCodeRow | null> {
  // The server token's Directus policy predates this collection; the code
  // gate, not the token policy, is the access control here. The route reads
  // exactly one row by hash.
  const token = await directusAdminToken(event)
  const response = await directusFetch<DirectusList<KioskCodeRow>>(
    event,
    '/items/branch_attendance_codes',
    {
      accessToken: token,
      query: {
        filter: {
          code_hash: { _eq: hashKioskCode(code) },
          expires_at: { _gt: new Date().toISOString() },
        },
        fields: 'id,branch,service_date,service_kind,expires_at,use_count,sent_at',
        limit: 1,
      },
    },
  )
  return response.data[0] ?? null
}

export function kioskTotal(input: BranchAttendanceSubmission): number {
  return input.men + input.women + input.children + input.teens + input.youth
}
