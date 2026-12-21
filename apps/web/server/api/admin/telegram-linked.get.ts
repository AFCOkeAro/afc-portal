import { requireSuperAdmin } from '../../utils/admin-guard'
import { loadLinkedTelegramAccounts } from '../../utils/telegram-linked'

/**
 * GET /api/admin/telegram-linked — every person/user linked to a Telegram
 * chat with their staff roles, modules and effective permissions.
 * Super-admin only: chat ids are personal delivery keys and the permission
 * summary spans the whole role model.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const data = await loadLinkedTelegramAccounts(event)
  return {
    data,
    meta: {
      total: data.length,
      generated_at: new Date().toISOString(),
    },
  }
})
