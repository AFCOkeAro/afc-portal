import { requireAccessViewer } from '../../utils/admin-guard'
import { MODULE_ACCESS_LEVELS, moduleManagerCatalog } from '../../utils/module-managers'

/** GET /api/admin/module-managers — module presets and access levels. */
export default defineEventHandler(async (event) => {
  await requireAccessViewer(event)
  return {
    data: {
      modules: moduleManagerCatalog().map((module) => ({
        key: module.key,
        label: module.label,
        to: module.to,
        icon: module.icon,
        collections: module.collections,
      })),
      levels: MODULE_ACCESS_LEVELS.map((level) => ({ ...level })),
    },
  }
})
