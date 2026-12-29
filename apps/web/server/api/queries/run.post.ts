import { getPortalScope, throwStoreUnavailable } from '../../utils/portal'
import {
  parseQuerySpec,
  parseRunOverrides,
  runQuerySpec,
} from '../../utils/query-builder'

/**
 * POST /api/queries/run — execute a builder spec over scoped registers.
 * Body: { spec, overrides? } where overrides are dashboard-level filters
 * (date_from/date_to + dimension filters), applied only where the source
 * carries that field.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const body = await readBody(event)
  const spec = parseQuerySpec(body?.spec ?? body)
  const overrides = parseRunOverrides(body?.overrides)
  try {
    return { data: await runQuerySpec(event, scope, spec, overrides) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'query_store', '0176')
  }
})
