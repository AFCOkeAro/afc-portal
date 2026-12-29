import { editTriggerChainStep } from '../../../../utils/trigger-chain-step-edit'

/** PATCH /api/workflows/trigger-chain/steps/:id — edit one campaign step. */
export default defineEventHandler((event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  return editTriggerChainStep(event, id)
})
