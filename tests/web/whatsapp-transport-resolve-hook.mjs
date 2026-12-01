/**
 * Resolve hook for the AFC-1307a WhatsApp contract tests.
 *
 * Portal source uses Nuxt-idiomatic extensionless relative imports
 * (`from './campaign-tick'`), and the shared package ships TypeScript
 * source with the same style plus directory imports (`from './schemas'`).
 * Node's type stripping cannot resolve those on its own. This hook maps
 * an extensionless relative specifier to its `.ts` file — or its
 * `/index.ts` for a directory — when the importer lives under
 * apps/web/server/utils/ or packages/shared/src/ and that file exists, so
 * the tests import the real modules instead of mirrors. Anything else
 * resolves normally.
 */
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const SCOPES = ['/apps/web/server/utils/', '/packages/shared/src/']

export async function resolve(specifier, context, next) {
  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    path.extname(specifier) === '' &&
    SCOPES.some((scope) => context.parentURL?.includes(scope))
  ) {
    const parentPath = fileURLToPath(context.parentURL)
    const base = path.join(path.dirname(parentPath), specifier)
    for (const target of [`${base}.ts`, path.join(base, 'index.ts')]) {
      if (existsSync(target)) {
        return { url: pathToFileURL(target).href, shortCircuit: true }
      }
    }
  }
  return next(specifier)
}
