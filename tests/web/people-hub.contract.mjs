import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('people hub nav (one entry, lists live under tabs)', () => {
  const src = codeOf('apps/web/utils/navigation.ts')

  it('the People section has a single dashboard entry', () => {
    const peopleItems = [...src.matchAll(/group: 'people',\s*inSidebar: true/g)]
    assert.equal(peopleItems.length, 1)
    assert.match(
      src,
      /label: 'People'[\s\S]*?to: '\/people\/dashboard'[\s\S]*?group: 'people'/,
    )
  })

  it('tags and worker claims moved to Admin', () => {
    assert.match(src, /label: 'Tags'[\s\S]*?to: '\/tags'[\s\S]*?group: 'admin'/)
    assert.match(src, /label: 'Worker claims'[\s\S]*?group: 'admin'/)
  })

  it('the gates travelled with the entries', () => {
    assert.match(src, /label: 'Tags'[\s\S]*?requires: \['people', 'update'\]/)
    assert.match(
      src,
      /label: 'Worker claims'[\s\S]*?requires: \['worker_claims', 'read'\]/,
    )
    assert.match(src, /label: 'People'[\s\S]*?requires: \['people', 'read'\]/)
  })
})

describe('people hub tabs (People / Household, no List suffix)', () => {
  it('the shared tab bar links the two lists', () => {
    const src = codeOf('apps/web/components/PeopleHubTabs.vue')
    assert.match(src, /label: 'People', to: '\/people'/)
    assert.match(src, /label: 'Household', to: '\/households'/)
    assert.doesNotMatch(src, /People list/)
    assert.doesNotMatch(src, /Household list/)
  })

  for (const [page, active] of [
    ['apps/web/pages/people/dashboard.vue', 'active="dashboard"'],
    ['apps/web/pages/people/index.vue', 'active="people"'],
    ['apps/web/pages/households/index.vue', 'active="households"'],
  ]) {
    it(`${page} marks its tab`, () => {
      assert.match(codeOf(page), new RegExp(active.replace(/"/g, '"')))
    })
  }
})

describe('people dashboard (figures + map + recents)', () => {
  const src = codeOf('apps/web/pages/people/dashboard.vue')

  it('carries the stats moved off the list page', () => {
    assert.match(src, /\/api\/people\/summary/)
    assert.match(src, /unlinked_people/)
    assert.match(src, /ageRows/)
    assert.match(src, /by_zone/)
  })

  it('the list page no longer carries stats', () => {
    const list = codeOf('apps/web/pages/people/index.vue')
    assert.doesNotMatch(list, /\/api\/people\/summary/)
    assert.doesNotMatch(list, /People dashboard/)
  })

  it('embeds the map with household and person pins only', () => {
    assert.match(src, /\/api\/map/)
    assert.match(src, /ChurchMap/)
    assert.match(src, /showHouseholds/)
    assert.match(src, /showPersons/)
    assert.match(src, /kind === 'household'/)
  })

  it('shows recent people and households with page-size counters', () => {
    assert.match(src, /recentPeopleLimit/)
    assert.match(src, /recentHouseholdsLimit/)
    assert.match(src, /limitOptions/)
    assert.match(src, /sort: 'recent'/)
    assert.match(src, /See all people/)
    assert.match(src, /See all households/)
  })
})

describe('not-in-a-family filter on the people list', () => {
  it('the Family filter offers all vs unlinked', () => {
    const src = codeOf('apps/web/pages/people/index.vue')
    assert.match(src, /householdFilterOptions/)
    assert.match(src, /Not in a family/)
    assert.match(src, /value: 'unlinked'/)
  })
})

describe('multi-surname families are identifiable on the household list', () => {
  it('the list route returns surnames and the head name', () => {
    const src = codeOf('apps/web/server/api/households/index.get.ts')
    assert.match(src, /first_name/)
    assert.match(src, /last_name/)
    assert.match(src, /surnames/)
    assert.match(src, /head_name/)
  })

  it('the list shows the head and the surname set', () => {
    const src = codeOf('apps/web/pages/households/index.vue')
    assert.match(src, /household\.head_name/)
    assert.match(src, /Surnames:/)
  })
})

describe('bulk create-household names every role up front', () => {
  it('the bulk schema accepts an explicit roles map', () => {
    const src = codeOf('packages/shared/src/schemas/people-bulk.ts')
    assert.match(src, /roles: z\.record\(uuidSchema, householdRoleSchema\)/)
  })

  it('the bulk route prefers explicit roles over the age rule', () => {
    const src = codeOf('apps/web/server/api/people/bulk.post.ts')
    assert.match(src, /explicitRoles/)
    assert.match(src, /explicitRoles\[id\] \?\? defaultHouseholdRole/)
  })

  it('the dialog lists every selected person with a role picker', () => {
    const src = codeOf('apps/web/pages/people/index.vue')
    assert.match(src, /bulkSelectedPeople/)
    assert.match(src, /bulkRoleOptions/)
    assert.match(src, /bulkRoles\[person\.id\]/)
  })
})
