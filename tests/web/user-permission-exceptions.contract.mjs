/**
 * Batch 59 contract — effective access preview + temporary per-user exceptions.
 *
 * Role profiles and scope stay the baseline; area/super admins can add a
 * reasoned, time-limited user grant/revoke (deny wins) and preview any account
 * without impersonating them. Every change and preview is audited.
 *
 * Run: node --test tests/web/user-permission-exceptions.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

const MIGRATION =
  'services/directus/schema/migrations/20261223_0262_user_permission_exceptions.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261223_0262_user_permission_exceptions.down.sql'
const HELPER = 'apps/web/server/utils/permission-exceptions.ts'
const EFFECTIVE = 'apps/web/server/utils/effective-permissions.ts'
const POST = 'apps/web/server/api/admin/users/[id]/exceptions.post.ts'
const DELETE = 'apps/web/server/api/admin/users/[id]/exceptions/[exceptionId].delete.ts'
const PREVIEW = 'apps/web/server/api/admin/users/[id]/effective.get.ts'
const AUDIT = 'apps/web/server/api/admin/permission-audit.get.ts'
const UI = 'apps/web/pages/admin/roles.vue'

describe('batch 59: temporary user exception schema', () => {
  it('migration creates exception + audit tables with expiry and revocation columns', () => {
    assert.ok(exists(MIGRATION))
    assert.ok(exists(DOWN))
    const sql = codeOf(MIGRATION)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS permission_exceptions/)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS permission_audit_log/)
    assert.match(sql, /expires_at\s+timestamptz NOT NULL/)
    assert.match(sql, /revoked_at\s+timestamptz/)
    assert.match(sql, /revoked_by\s+uuid/)
    assert.match(sql, /effect IN \('grant', 'revoke'\)/)
    assert.match(sql, /action IN \('create', 'read', 'update', 'delete'\)/)
    assert.match(sql, /permission_exceptions_expiry_after_creation/)
    assert.match(sql, /GRANT INSERT[\s\S]*permission_exceptions TO directus_app/)
    assert.match(sql, /GRANT UPDATE \(revoked_at, revoked_by\)/)
    assert.match(sql, /GRANT SELECT, INSERT ON permission_audit_log/)
    assert.doesNotMatch(sql, /GRANT DELETE ON permission_exceptions/)
  })

  it('rollback removes both tables and Directus registrations', () => {
    const sql = codeOf(DOWN)
    assert.match(sql, /DROP TABLE IF EXISTS permission_audit_log/)
    assert.match(sql, /DROP TABLE IF EXISTS permission_exceptions/)
    assert.match(sql, /directus_collections/)
    assert.match(sql, /directus_fields/)
  })
})

describe('batch 59: permission resolution applies exceptions with deny-wins', () => {
  it('portal loads per-user exceptions and revokes win across sources', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /loadUserPermissionExceptions/)
    assert.match(portal, /exceptionsAsOverrides/)
    assert.match(portal, /matching\.some\(\(entry\) => entry\.effect === 'revoke'\)/)
    assert.match(portal, /matching\.some\(\(entry\) => entry\.effect === 'grant'\)/)
  })

  it('the helper ignores expired and revoked rows and keeps revokes on top', () => {
    const helper = codeOf(HELPER)
    assert.match(helper, /export function isPermissionExceptionActive/)
    assert.match(helper, /expires > now/)
    assert.match(helper, /if \(row\.revoked_at\) return false/)
    assert.match(helper, /if \(revoked\.has\(key\) \|\| have\.has\(key\)\) continue/)
    assert.match(helper, /forgetUserPermissionExceptionCache/)
  })

  it('session permissions and Telegram mini access include exceptions', () => {
    const me = codeOf('apps/web/server/api/me/permissions.get.ts')
    assert.match(me, /loadUserPermissionExceptions/)
    assert.match(me, /applyUserPermissionExceptions/)
    assert.match(me, /grantsBeforeSections/)
    const mini = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(mini, /loadUserPermissionExceptions/)
    assert.match(mini, /exceptionsAsOverrides/)
  })
})

describe('batch 59: effective access preview', () => {
  it('builds grants, sections, hidden fields and the visible menu read-only', () => {
    const src = codeOf(EFFECTIVE)
    assert.match(src, /resolveEffectivePermissionsForUser/)
    assert.match(src, /visibleNavigationSections/)
    assert.match(src, /hiddenFieldsForRoles/)
    assert.match(src, /sectionAllowedForRoles/)
    assert.match(src, /resolvePositionalAccess/)
    assert.match(src, /resolveLiveUserScope/)
    assert.match(src, /temporary exception/)
    assert.match(src, /exceptionRevokes/)
    assert.match(src, /loadUserPermissionExceptions/)
    assert.doesNotMatch(src, /impersonat/i)
  })

  it('preview route is access-viewer gated, coverage checked and audited', () => {
    const src = codeOf(PREVIEW)
    assert.match(src, /requireAccessViewer/)
    assert.match(src, /loadAccessCoverage/)
    assert.match(src, /coverageAllowsUser/)
    assert.match(src, /resolveEffectivePermissionsForUser/)
    assert.match(src, /recordPermissionAudit/)
    assert.match(src, /effective_preview/)
  })
})

describe('batch 59: exception administration and audit', () => {
  it('create route is area-only, scoped, reasoned, capped and audited', () => {
    const src = codeOf(POST)
    assert.match(src, /requireArea/)
    assert.match(src, /assertCanManagePermissionTarget/)
    assert.match(src, /COLLECTIONS/)
    assert.match(src, /startsWith\('directus_'\)/)
    assert.match(src, /const MAX_DAYS = 90/)
    assert.match(src, /reason\.length < 5/)
    assert.match(src, /reason\.length > 500/)
    assert.match(src, /expires_at: expiresAt\.toISOString\(\)/)
    assert.match(src, /eventType: 'exception_created'/)
    assert.match(src, /recordPermissionAudit/)
    assert.match(src, /forgetUserPermissionExceptionCache/)
  })

  it('delete route revokes without deleting rows and audits', () => {
    const src = codeOf(DELETE)
    assert.match(src, /requireArea/)
    assert.match(src, /assertCanManagePermissionTarget/)
    assert.match(src, /method: 'PATCH'/)
    assert.match(src, /revoked_at: revokedAt/)
    assert.match(src, /revoked_by: scope\.session\.user\.id/)
    assert.doesNotMatch(src, /method: 'DELETE'/)
    assert.match(src, /eventType: 'exception_revoked'/)
    assert.match(src, /forgetUserPermissionExceptionCache/)
  })

  it('audit endpoint is area-only and capped by the loader', () => {
    const src = codeOf(AUDIT)
    assert.match(src, /requireArea/)
    assert.match(src, /loadPermissionAudit/)
    const helper = codeOf(HELPER)
    assert.match(helper, /Math\.min\(Math\.max\(options\.limit \?\? 50, 1\), 200\)/)
  })

  it('admin UI exposes effective preview, temporary exception form and audit trail', () => {
    const src = codeOf(UI)
    assert.match(src, /Effective access/)
    assert.match(src, /Effective access preview &amp; temporary exceptions/)
    assert.match(src, /\/effective`/)
    assert.match(src, /\/exceptions`/)
    assert.match(src, /api\.remove\(/)
    assert.match(src, /Save temporary exception/)
    assert.match(src, /Visible sidebar menu/)
    assert.match(src, /Effective capabilities/)
    assert.match(src, /Audit trail/)
    assert.match(src, /Preview/)
  })
})
