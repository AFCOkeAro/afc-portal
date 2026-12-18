import { editTriggerChainStep } from '../../utils/trigger-chain-step-edit'

/**
 * Legacy PATCH /api/workflows/trigger-chain-steps (campaign_steps edit).
 * Kept for older clients; current UI uses /api/workflows/trigger-chain/steps/:id.
 */
export default defineEventHandler(async (event) => {
  const raw = (await readBody(event).catch(() => ({}))) as Record<string, unknown>
  const query = getQuery(event)
  const id = String((typeof query.id === 'string' ? query.id : '') || raw?.id || '')
  return editTriggerChainStep(event, id, raw)
})
