import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const CANDIDATE_PATHS = [
  path.resolve(process.cwd(), 'scripts/print-agent.mjs'),
  path.resolve(process.cwd(), '../scripts/print-agent.mjs'),
  path.resolve(process.cwd(), '../../scripts/print-agent.mjs'),
  '/app/scripts/print-agent.mjs',
]

/**
 * GET /api/print-agent.mjs — download the single-file badge print agent.
 *
 * Public, session-free static asset: the script contains no secrets (each
 * event still requires its own print-agent token). Venue laptops/badge
 * servers no longer need a git checkout of the portal; they download this
 * one file and run `node print-agent.mjs ...`.
 */
export default defineEventHandler(async (event) => {
  let source = ''
  let lastError: unknown = null
  for (const candidate of CANDIDATE_PATHS) {
    try {
      source = await readFile(candidate, 'utf8')
      lastError = null
      break
    } catch (error) {
      lastError = error
    }
  }
  if (!source) {
    console.error('[print-agent] script missing from runtime image', lastError)
    throw createError({
      statusCode: 503,
      statusMessage: 'The print agent download is unavailable on this server',
      data: { code: 'print_agent_unavailable' },
    })
  }
  const checksum = createHash('sha256').update(source).digest('hex')
  setResponseHeaders(event, {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Content-Disposition': 'attachment; filename="print-agent.mjs"',
    'Cache-Control': 'public, max-age=300',
    'X-Print-Agent-Sha256': checksum,
  })
  return source
})
