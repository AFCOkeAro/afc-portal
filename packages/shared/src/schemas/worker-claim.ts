/**
 * Worker profile claim (board directive 2026-12-05).
 *
 * Proof is surname + date of birth plus manual approval by a role-holder:
 * no OTP channel is universal (no SMS, not every worker has email, not
 * every phone is on WhatsApp). The headshot is part of the claim and may be
 * attached at claim time or added later; a plain background is advised so
 * it can be stripped to the portrait alone.
 */
import { z } from 'zod'
import { dateSchema, emailSchema, optionalText, phoneSchema } from './common'

export const workerClaimSchema = z.object({
  surname: z.string().trim().min(1, 'Surname is required').max(120),
  date_of_birth: dateSchema,
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || phoneSchema.safeParse(value).success, {
      message: 'Enter a valid phone number with country code',
    })
    .optional(),
  email: emailSchema.optional(),
  branch: z.string().trim().min(1, 'Choose your branch').max(36),
  /** Idempotency key minted client-side; retried submits return the row. */
  idempotency_key: z.string().trim().max(64).optional(),
})

export type WorkerClaimForm = z.infer<typeof workerClaimSchema>

export const workerClaimReviewSchema = z.object({
  /** Required only when the claim matched zero or several people. */
  person_id: z.string().trim().min(1).max(64).optional(),
})

export type WorkerClaimReview = z.infer<typeof workerClaimReviewSchema>

export const workerClaimRejectSchema = z.object({
  reason: z.string().trim().min(1, 'Give a reason').max(500),
})

export type WorkerClaimReject = z.infer<typeof workerClaimRejectSchema>

export const WORKER_CLAIM_STATUSES = ['pending', 'approved', 'rejected'] as const
export type WorkerClaimStatus = (typeof WORKER_CLAIM_STATUSES)[number]
