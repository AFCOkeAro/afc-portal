/**
 * WhatsApp delivery-receipt mapping (comms history open/delivery status).
 *
 * Pure: no env reads, no network, unit-testable. The webhook advances the
 * logged recipient row (communication_recipients) by wamid; the history UI
 * reads the resulting sent/delivered/read timestamps as delivery and open
 * status.
 */

export type ReceiptStatus = 'sent' | 'delivered' | 'read' | 'failed'

/** Forward-only rank. A receipt never moves a row backwards and a provider
 * failure never overwrites an `read` row. */
const RECEIPT_RANK: Record<string, number> = {
  queued: 0,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 4,
}

export interface ReceiptPatch {
  status: ReceiptStatus
  stampField: 'sent_at' | 'delivered_at' | 'read_at' | null
}

/**
 * Map one Meta message status to a recipient patch, or null when the status
 * is not a delivery receipt.
 */
export function receiptPatchForStatus(
  status: string | null | undefined,
): ReceiptPatch | null {
  switch (
    String(status ?? '')
      .trim()
      .toLowerCase()
  ) {
    case 'sent':
      return { status: 'sent', stampField: 'sent_at' }
    case 'delivered':
      return { status: 'delivered', stampField: 'delivered_at' }
    case 'read':
    case 'seen':
      return { status: 'read', stampField: 'read_at' }
    case 'failed':
    case 'undelivered':
      return { status: 'failed', stampField: null }
    default:
      return null
  }
}

/**
 * Whether a receipt may advance a row from `current` to `next`. Forward
 * only: `failed` applies unless the row is already `read`.
 */
export function mayAdvanceReceipt(
  current: string | null | undefined,
  next: ReceiptStatus,
): boolean {
  const at =
    RECEIPT_RANK[
      String(current ?? '')
        .trim()
        .toLowerCase()
    ] ?? 0
  if (next === 'failed') return current !== 'read'
  return (RECEIPT_RANK[next] ?? 0) > at
}
