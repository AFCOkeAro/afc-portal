/**
 * AFC-1476 Dec 2026 batch 42 contract:
 * - Pastors with explicit custom read-only module roles keep view-only
 *   Telegram permissions: positional-leader fallbacks do not add write actions.
 * - Module managers include focused Ushers (weekly attendance + special
 *   programs) and Newcomers (welfare follow-up) presets.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('View-only pastor roles and ministry module presets', () => {
  it('lets explicit custom roles control view-only Telegram access for pastors', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /STAFF_ROLES,/)
    assert.match(
      access,
      /const builtInOrMemberRoles = new Set<string>\(\[\.\.\.STAFF_ROLES, 'member'\]\)/,
    )
    assert.match(access, /const hasExplicitCustomRole = roles\.some\(/)
    assert.match(
      access,
      /const positionalPastorFallback = isPastorLeader && !hasExplicitCustomRole/,
    )
    assert.match(
      access,
      /const leaderUsher = positionalPastorFallback && canSection\(scope, 'usher'\)/,
    )
    assert.match(
      access,
      /const leaderOffice = positionalPastorFallback && canSection\(scope, 'office'\)/,
    )
    assert.match(
      access,
      /const leaderEvents = positionalPastorFallback && canSection\(scope, 'events'\)/,
    )
    assert.match(access, /!hasExplicitCustomRole &&\s*canSection\(scope, 'youth'\)/)
    assert.match(access, /const canSubmitSundaySchool =\s*positionalPastorFallback \|\|/)
    assert.match(
      access,
      /const canViewBscs =\s*can\(scope, 'bible_study_centres', 'read'\) \|\| positionalPastorFallback/,
    )
    assert.match(access, /const hasProfileGrant =\s*positionalPastorFallback \|\|/)
    // Explicit grants still allow what the custom role does grant.
    assert.match(
      access,
      /const canSubmitAttendance =\s*leaderUsher \|\|\s*can\(scope, 'attendance_sessions', 'create'\)/,
    )
    assert.match(
      access,
      /const canManageNewcomers = leaderUsher \|\| can\(scope, 'visitors', 'read'\)/,
    )
  })

  it('adds focused Ushers and Newcomers module manager presets', () => {
    const util = codeOf('apps/web/server/utils/module-managers.ts')
    assert.match(util, /export const SERVICE_MODULE_PRESETS: ModuleDef\[\]/)
    assert.match(util, /key: 'ushers_attendance'/)
    assert.match(util, /Ushers — weekly attendance & special programs/)
    assert.match(util, /'attendance_sessions'/)
    assert.match(util, /'attendance_sheets'/)
    assert.match(util, /'attendance_records'/)
    assert.match(util, /'attendance_counts'/)
    assert.match(util, /key: 'newcomers'/)
    assert.match(util, /Newcomers — welfare follow-up/)
    assert.match(util, /'visitors'/)
    assert.match(util, /'visitor_follow_ups'/)
    assert.match(util, /'visitor_journey_stages'/)
    assert.match(util, /'visitor_journey_transitions'/)
    assert.match(util, /\.\.\.SERVICE_MODULE_PRESETS,/)
    assert.match(util, /to: '\/attendance\/weekly'/)
    assert.match(util, /to: '\/visitors'/)
  })

  it('module manager API accepts the presets through the shared catalog', () => {
    const post = codeOf('apps/web/server/api/admin/module-managers.post.ts')
    assert.match(post, /moduleManagerCatalog\(\)\.find\(\(m\) => m\.key === moduleKey\)/)
    assert.match(post, /moduleActions\(accessLevel\)/)
    assert.match(post, /MODULE_ACCESS_LEVELS/)
    const get = codeOf('apps/web/server/api/admin/module-managers.get.ts')
    assert.match(get, /moduleManagerCatalog\(\)\.map/)
  })
})
