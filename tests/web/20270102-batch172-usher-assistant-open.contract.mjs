/**
 * Regression contract: usher assistant assignment opens from the hierarchy
 * profile even when the role has no main holder yet, explains the prerequisite
 * and takes the admin straight to the main-holder assignment. Branch admins
 * can assign roles from their leadership_appointments grant, and positional
 * module access refreshes immediately after head/assistant changes.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('Usher assistant assignment opens and guides main-holder setup', () => {
  it('keeps the assistant button clickable without a main holder and guides setup', () => {
    const ui = read('apps/web/components/HierarchyProfileView.vue')
    const canAssign = ui.slice(
      ui.indexOf('const canAssignRoles = computed('),
      ui.indexOf('const showRoleModal'),
    )
    assert.ok(canAssign.length > 0, 'canAssignRoles block exists')
    assert.doesNotMatch(canAssign, /canEditLeadership\.value/)
    assert.match(canAssign, /leadershipAppointments/)
    assert.match(
      ui,
      /const assistantNeedsHead = computed\(\(\) => !assistantTarget\.value\?\.person\)/,
    )
    assert.match(ui, /function openAssistantModal\(role: LeadershipRoleRow\): void/)
    assert.doesNotMatch(ui, /:disabled="!role\.person"/)
    assert.match(ui, /Assign the main role holder first/)
    assert.match(ui, /Assign main role holder/)
    assert.match(ui, /function openAssistantHeadRole\(\): void/)
    assert.match(ui, /Assign the main role holder before adding an assistant/)
    assert.match(
      ui,
      /showAssistantModal\.value = false[\s\S]{0,120}openRoleModal\(role\)/,
    )
  })

  it('invalidates positional module access after leadership or assistant changes', () => {
    const assistant = read('apps/web/server/api/leadership/roles/assistant.post.ts')
    assert.match(
      assistant,
      /import \{ forgetPositionModuleCache \} from '\.\.\/\.\.\/\.\.\/utils\/position-modules'/,
    )
    assert.match(assistant, /forgetPositionModuleCache\(\)/)
    const roles = read('apps/web/server/api/leadership/roles.post.ts')
    assert.match(
      roles,
      /import \{ forgetPositionModuleCache \} from '\.\.\/\.\.\/utils\/position-modules'/,
    )
    assert.match(roles, /forgetPositionModuleCache\(\)/)
  })
})
