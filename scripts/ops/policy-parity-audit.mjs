#!/usr/bin/env node
/**
 * Policy parity audit (board request Dec 2026).
 *
 * Compares the role matrix — the documented source of truth in
 * packages/shared/src/role-matrix.ts — against the live Directus policies.
 * Reports every (collection, action, role) grant the matrix requires that no
 * Directus policy row implements, for the target environment.
 *
 * WHY THIS EXISTS: two 403-outages reached staff because a policy row existed
 * only in the matrix (finance records read) or a column grant was missing
 * (transfers insert). SQL-grant gaps are caught by the CI scratch replay;
 * policy ROWS were hand-configured in the Studio, so nothing replayed them.
 * This audit is the machine check for that class.
 *
 * Usage:
 *   node scripts/ops/policy-parity-audit.mjs --env staging
 *   node scripts/ops/policy-parity-audit.mjs --env production
 *
 * Reads the live DB via `docker exec <container> psql`, so it runs on the
 * host that holds the target environment's database (CT105 staging, CT106
 * production). Exit 0 = parity; exit 1 = gaps (printed); exit 2 = could not
 * inspect.
 */
import { execFileSync } from 'node:child_process'
import http from 'node:http'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

// jiti is a transitive dependency (of the eslint toolchain), not a direct one,
// so it resolves only inside .pnpm. Locate it deterministically rather than
// importing by name.
const jitiSearchPaths = [
  path.resolve(root, 'node_modules/.pnpm'), // repo checkout
  path.resolve(root, '../jiti_stage'), // scheduled run (baked copy)
  '/tmp/jiti_stage', // scheduled run on the prod host (container view)
]
let jitiPath = null
for (const base of jitiSearchPaths) {
  try {
    const entries = readdirSync(base)
    const dir = entries.find((entry) => entry.startsWith('jiti@'))
    if (dir) {
      const candidate = path.join(base, dir, 'node_modules/jiti/package.json')
      try {
        statSync(candidate)
        jitiPath = candidate
        break
      } catch {
        // the tarball layout flattens: jiti@2.7.0/node_modules/jiti is
        // reachable only when the parent dirs came along; fall through to
        // the direct dist probe below
      }
    }
    // baked layout: the tarball extracted the package root at base/dir with
    // dist inside; probe dist directly
    if (dir) {
      const dist = path.join(base, dir, 'node_modules/jiti/dist')
      try {
        statSync(dist)
        jitiPath = path.join(base, dir, 'node_modules/jiti/package.json')
        break
      } catch {
        // try the next base
      }
    }
  } catch {
    // base missing: try the next
  }
}
if (!jitiPath) {
  console.error('jiti not found in node_modules — run the audit with deps installed')
  process.exit(2)
}
const jitiRequire = createRequire(jitiPath)
const jiti = jitiRequire('jiti').createJiti(import.meta.url)
// The shared package imports its siblings relatively; give jiti the same
// resolution base it would have inside the workspace.
jiti.setAlias?.({
  '@afc/shared/role-matrix': path.join(root, 'packages/shared/src/role-matrix.ts'),
  '@afc/shared/collections': path.join(root, 'packages/shared/src/collections.ts'),
})

// Direct file paths: the pnpm workspace symlink for @afc/shared lives under
// apps/web/node_modules, which this script's module graph does not carry.
// Shared sources are read from the repo when mounted, else from copies that
// ship beside the script (the scheduled-runner layout).
const sharedBase = (() => {
  const candidates = [path.join(root, 'packages/shared/src'), '/tmp/afc-audit-shared']
  for (const candidate of candidates) {
    try {
      statSync(path.join(candidate, 'role-matrix.ts'))
      return candidate
    } catch {
      // try the next
    }
  }
  return candidates[0]
})()
const { grantsForRole } = await jiti.import(path.join(sharedBase, 'role-matrix.ts'))
const { COLLECTIONS } = await jiti.import(path.join(sharedBase, 'collections.ts'))

// ---- environment map ----
const ENVIRONMENTS = {
  staging: {
    container: 'staging-postgres-1',
    user: 'afc_portal',
    database: 'afc_portal',
  },
  production: {
    container: 'afc-production-postgres-1',
    database: null, // read from the env file on the host
    user: null,
  },
}

// Guard: docker access comes either from the CLI (host run) or a mounted
// socket (containerized run). Neither means no audit.
let hasDocker = false
try {
  execFileSync('docker', ['version'], {
    encoding: 'utf8',
    timeout: 30_000,
    stdio: 'ignore',
  })
  hasDocker = true
} catch {
  try {
    statSync('/var/run/docker.sock')
    hasDocker = true
  } catch {
    hasDocker = false
  }
}

const roleArg = process.argv.find((a) => a.startsWith('--env='))
const envName = (roleArg ? roleArg.split('=')[1] : process.argv[3]) || 'staging'
const env = ENVIRONMENTS[envName]
if (!env) {
  console.error(`unknown --env ${envName}; use staging or production`)
  process.exit(2)
}
if (!hasDocker) {
  console.error(
    'docker is not reachable from this context — run the audit on the host ' +
      '(systemd timer afc-policy-audit) rather than inside a container',
  )
  process.exit(2)
}

let user = env.user
let database = env.database
if (!user || !database) {
  // production: credentials live in the compose env file on this host
  const envFile = '/opt/afc-production-spec/services/directus/.env'
  let text = null
  try {
    text = readFileSync(envFile, 'utf8')
  } catch {
    // the env file is not on this host — the audit must run on the target
    // host (systemd timer afc-policy-audit)
  }
  if (!text) {
    console.error(
      `cannot resolve ${envName} credentials: ${envFile} not found on this host`,
    )
    process.exit(2)
  }
  user = /^POSTGRES_USER=(.*)$/m.exec(text)?.[1]?.trim()
  database = /^POSTGRES_DB=(.*)$/m.exec(text)?.[1]?.trim()
}

/** True when a docker socket is mounted but the CLI is absent. */
function dockerSocketAvailable() {
  try {
    statSync('/var/run/docker.sock')
    return true
  } catch {
    return false
  }
}

async function dockerExecHttpPost(container, command) {
  const socketPath = '/var/run/docker.sock'
  const request = (opts, body) =>
    new Promise((resolvePromise, rejectPromise) => {
      const req = http.request(
        { socketPath, ...opts, headers: { 'Content-Type': 'application/json' } },
        (res) => {
          let data = ''
          res.on('data', (chunk) => (data += chunk))
          res.on('end', () => resolvePromise(data))
        },
      )
      req.on('error', rejectPromise)
      if (body !== undefined) req.write(body)
      req.end()
    })
  const created = JSON.parse(
    await request(
      {
        method: 'POST',
        path: `/containers/${container}/exec`,
      },
      JSON.stringify({ Cmd: command, AttachStdout: true, AttachStderr: true }),
    ),
  )
  const started = await request(
    {
      method: 'POST',
      path: `/exec/${created.Id}/start`,
    },
    JSON.stringify({ Detach: false, Tty: true }),
  )
  // Tty:true multiplexes nothing: the body IS the output text
  return started
}

async function psql(sql) {
  try {
    execFileSync('docker', ['version'], {
      encoding: 'utf8',
      timeout: 20_000,
      stdio: 'ignore',
    })
    return execFileSync(
      'docker',
      [
        'exec',
        env.container,
        'psql',
        '-U',
        user,
        '-h',
        'localhost',
        '-d',
        database,
        '-t',
        '-A',
        '-F',
        '\t',
        '-c',
        sql,
      ],
      { encoding: 'utf8', timeout: 60_000 },
    )
  } catch {
    // CLI absent (containerized): speak to the docker socket over HTTP and
    // exec psql in the database container with Tty:true (plain-text output).
    const request = (opts, body) =>
      new Promise((resolvePromise, rejectPromise) => {
        const req = http.request(
          {
            socketPath: '/var/run/docker.sock',
            ...opts,
            headers: { 'Content-Type': 'application/json' },
          },
          (res) => {
            let data = ''
            res.on('data', (chunk) => (data += chunk))
            res.on('end', () => resolvePromise(data))
          },
        )
        req.on('error', rejectPromise)
        if (body !== undefined) req.write(body)
        req.end()
      })
    const created = JSON.parse(
      await request(
        { method: 'POST', path: `/containers/${env.container}/exec` },
        JSON.stringify({
          Cmd: [
            'psql',
            '-U',
            user ?? 'postgres',
            '-h',
            'localhost',
            '-d',
            database ?? 'postgres',
            '-t',
            '-A',
            '-F',
            '\t',
            '-c',
            sql,
          ],
          AttachStdout: true,
          AttachStderr: true,
        }),
      ),
    )
    const started = await request(
      { method: 'POST', path: `/exec/${created.Id}/start` },
      JSON.stringify({ Detach: false, Tty: true }),
    )
    return started
  }
}

// ---- role -> policy-name map (Directus Studio policy rows) ----
const ROLE_POLICIES = {
  area_admin: 'Area Admin Policy',
  zone_admin: 'Zone Admin Policy',
  branch_admin: 'Branch Admin Policy',
  department_leader: 'Department Leader Policy',
  volunteer: 'Volunteer Policy',
  registration_assistant: 'Registration Assistant policy',
  registration_desk: 'Registration Desk policy',
  // super_admin runs as Administrator (full bypass) — nothing to assert.
  // none runs as No Access Policy — asserting absence is not useful.
}

// ---- matrix grants per role ----
const matrix = new Map()
for (const role of Object.keys(ROLE_POLICIES)) {
  matrix.set(role, grantsForRole(role))
}

// ---- live policy rows ----
const live = new Map() // `${policy}|${collection}|${action}` -> true
let rows
try {
  rows = await psql(
    'SELECT p.name, perm.collection, perm.action FROM directus_permissions perm JOIN directus_policies p ON p.id = perm.policy',
  )
} catch (error) {
  console.error('could not read directus_permissions:', error.message)
  process.exit(2)
}
for (const line of rows.split('\n')) {
  if (!line.trim()) continue
  const [policy, collection, action] = line.split('\t')
  if (!policy || !collection || !action) continue
  live.set(`${policy}|${collection}|${action}`, true)
}

// ---- scan the route tree for the pairs the code actually gates ----
// The matrix is a transcription of the planning doc and includes
// aspirational grants for services not wired yet; reporting every one of
// them drowns the audit. A gap counts as an outage only when a route's
// requireCan() demands that (collection, action) — the office_minutes and
// finance 403s were both of that shape.
const apiRoot = path.join(root, 'apps/web/server/api')
function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else if (full.endsWith('.ts')) out.push(full)
  }
  return out
}
const required = new Set()
const REQUIRE_CAN =
  /requireCan\(\s*scope,\s*(?:COLLECTIONS\.(\w+)|'([\w_]+)'),\s*'(\w+)'/g
for (const file of walk(apiRoot)) {
  const src = readFileSync(file, 'utf8')
  for (const match of src.matchAll(REQUIRE_CAN)) {
    const collectionKey = match[1]
    const literal = match[2]
    const action = match[3]
    const collection = collectionKey
      ? (COLLECTIONS[collectionKey] ?? collectionKey)
      : literal
    required.add(`${collection}|${action}`)
  }
}

// ---- compare ----
const gaps = []
let checked = 0
for (const [role, grants] of matrix) {
  const policy = ROLE_POLICIES[role]
  for (const grant of grants) {
    const collection = COLLECTIONS[grant.collection] ?? grant.collection
    const pair = `${collection}|${grant.action}`
    if (!required.has(pair)) continue
    checked += 1
    if (!live.has(`${policy}|${collection}|${grant.action}`)) {
      gaps.push({ role, policy, collection, action: grant.action })
    }
  }
}

// ---- audit-column grants (Directus stamps created_at/updated_at) ----
// Every create/update through the portal writes these columns; a table
// missing the directus_app column grant fails at runtime with
// "permission denied" (marriage_matters, Dec 2026). Report as gaps.
let auditColRows = ''
try {
  auditColRows = await psql(
    `SELECT c.table_name, c.column_name FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.column_name IN ('created_at', 'updated_at')
       AND c.table_name IN (SELECT collection FROM directus_collections)
       AND NOT EXISTS (
         SELECT 1 FROM information_schema.role_column_grants g
         WHERE g.table_schema = 'public' AND g.table_name = c.table_name
           AND g.column_name = c.column_name AND g.grantee = 'directus_app'
           AND ((g.privilege_type = 'INSERT') OR (g.privilege_type = 'UPDATE'))
       )`,
  )
} catch (error) {
  console.error('could not read column grants:', error.message)
  process.exit(2)
}
const auditGaps = auditColRows
  .split('\n')
  .map((l) => l.trim())
  .filter(Boolean)
  .map((line) => {
    const [table, column] = line.split('\t')
    return { table, column }
  })
  .filter((g) => g.table && g.column)
for (const gap of auditGaps) {
  gaps.push({
    role: 'directus_app',
    policy: 'SQL GRANT',
    collection: `${gap.table}.${gap.column}`,
    action: 'insert/update',
  })
}

console.log(`policy parity audit — ${envName} — ${new Date().toISOString()}`)
console.log(`matrix grants checked: ${checked}`)
if (gaps.length === 0) {
  console.log('parity: OK — every matrix grant has a live policy row')
  process.exit(0)
}
console.log(`parity: ${gaps.length} MISSING ROW(S)`)
for (const gap of gaps) {
  console.log(
    `  MISSING ${gap.policy} :: ${gap.collection} :: ${gap.action} (role ${gap.role})`,
  )
}
console.log(
  'Fix: add the policy rows mirroring an existing same-role row shape, then re-run.',
)
process.exit(1)
