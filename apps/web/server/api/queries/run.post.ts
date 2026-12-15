import { getPortalScope, throwStoreUnavailable } from '../../utils/portal'
import { parseQuerySpec, runQuerySpec } from '../../utils/query-builder'

/** POST /api/queries/run — execute a builder spec over scoped registers. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const body = await readBody(event)
  const spec = parseQuerySpec(body?.spec ?? body)
  try {
    return { data: await runQuerySpec(event, scope, spec) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'query_store', '0176')
  }
})
