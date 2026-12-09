import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('department ministries: editable, archivable', () => {
  it('ministry types are first-class creatable', () => {
    assert.match(
      codeOf('packages/shared/src/schemas/department.ts'),
      /DEPARTMENT_MINISTRY_TYPES/,
    )
    assert.match(
      codeOf('apps/web/server/api/departments/index.post.ts'),
      /departmentMinistryCreateSchema/,
    )
  })

  it('PATCH edits ministries and groups (placement immobile)', () => {
    const src = codeOf('apps/web/server/api/departments/[id].patch.ts')
    assert.doesNotMatch(src, /not_a_group/)
    assert.match(src, /form\.code/)
    assert.match(src, /Scope placement/)
  })

  it('archive endpoint flips to inactive, never deletes', () => {
    assert.match(
      codeOf('apps/web/server/api/departments/[id]/archive.post.ts'),
      /status: 'inactive'/,
    )
  })

  it('department page edits details and archives', () => {
    const src = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(src, /saveEditDept/)
    assert.match(src, /confirmArchiveDept/)
    assert.match(src, /Archive department/)
  })

  it('roles cover treasurer and secretary', () => {
    assert.match(
      codeOf('packages/shared/src/schemas/department.ts'),
      /'treasurer'/,
    )
    assert.match(
      codeOf('packages/shared/src/schemas/department.ts'),
      /'secretary'/,
    )
  })
})

describe('ministry seed: five units + auto-assign', () => {
  it('seed endpoint creates units and links holders by role prefix', () => {
    const src = codeOf('apps/web/server/api/departments/seed-ministries.post.ts')
    assert.match(src, /TEACHERS/)
    assert.match(src, /USHERS/)
    assert.match(src, /MINISTERS/)
    assert.match(src, /CHORISTERS/)
    assert.match(src, /worker_roles/)
  })

  it('list offers seed to the area team', () => {
    assert.match(codeOf('apps/web/pages/departments/index.vue'), /seedMinistries/)
    assert.match(codeOf('apps/web/pages/departments/index.vue'), /Seed ministry units/)
  })
})

describe('sunday school levels + placement', () => {
  it('levels + sub-class model in types', () => {
    const src = codeOf('packages/shared/src/types.ts')
    assert.match(src, /SundaySchoolLevel/)
    assert.match(src, /elementary/)
    assert.match(src, /sign_language/)
  })

  it('placement endpoint groups members by age band', () => {
    const src = codeOf('apps/web/server/api/sunday-school/placement.get.ts')
    assert.match(src, /levelForAge/)
    assert.match(src, /sign_language/)
    assert.match(src, /nursing_parent/)
  })
})

describe('tasks: probe filter, zone-aware updates, approve + remove', () => {
  it('list drops probe rows', () => {
    assert.match(codeOf('apps/web/server/api/tasks/index.get.ts'), /probe/i)
  })

  it('update resolves scope with zone fallback', () => {
    assert.match(
      codeOf('apps/web/server/api/tasks/[id].patch.ts'),
      /zoneScopeFilter/,
    )
  })

  it('admins can remove (cancel, never delete)', () => {
    assert.ok(existsSync(path.join(root, 'apps/web/server/api/tasks/[id].delete.ts')))
    assert.match(
      codeOf('apps/web/server/api/tasks/[id].delete.ts'),
      /status: 'cancelled'/,
    )
  })

  it('detail approves and offers admin remove', () => {
    const src = codeOf('apps/web/pages/tasks/[id].vue')
    assert.match(src, /label="Approve"/)
    assert.match(src, /removeTask/)
    assert.match(src, /label="Remove \(admin\)"/)
  })
})

describe('workflows are templates; chains edit steps', () => {
  it('workflows page is single-surface (no tasks tab)', () => {
    const src = codeOf('apps/web/pages/workflows.vue')
    assert.doesNotMatch(src, /TABS/)
    assert.doesNotMatch(src, /tab === 'tasks'/)
    assert.match(src, /title="Workflows"/)
    assert.match(src, /TASK_TEMPLATES/)
  })

  it('step edit endpoint writes the registry the preview reads', () => {
    assert.ok(
      existsSync(
        path.join(
          root,
          'apps/web/server/api/workflows/trigger-chain/steps/[id].patch.ts',
        ),
      ),
    )
    assert.match(
      codeOf('apps/web/server/api/workflows/trigger-chain/steps/[id].patch.ts'),
      /campaign_steps/,
    )
  })

  it('chains page edits steps inline', () => {
    const src = codeOf('apps/web/pages/communications/chains.vue')
    assert.match(src, /Edit steps/)
    assert.match(src, /openStepEdit/)
    assert.match(src, /\/api\/workflows\/trigger-chain\/steps\//)
  })
})
