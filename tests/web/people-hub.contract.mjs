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

  it('tags stay in Admin and workers moved to Church Office', () => {
    assert.match(src, /label: 'Tags'[\s\S]*?to: '\/tags'[\s\S]*?group: 'admin'/)
    assert.match(
      src,
      /label: 'Workers'[\s\S]*?to: '\/workers\/claims'[\s\S]*?group: 'office'/,
    )
  })

  it('the gates travelled with the entries', () => {
    assert.match(src, /label: 'Tags'[\s\S]*?requires: \['people', 'update'\]/)
    assert.match(src, /label: 'Workers'[\s\S]*?requires: \['worker_claims', 'read'\]/)
    assert.match(src, /label: 'People'[\s\S]*?requires: \['people', 'read'\]/)
  })
})

describe('people hub tabs (Dashboard / People / Household)', () => {
  it('the shared tab bar links all three pages', () => {
    const src = codeOf('apps/web/components/PeopleHubTabs.vue')
    assert.match(src, /label: 'Dashboard', to: '\/people\/dashboard'/)
    assert.match(src, /label: 'People', to: '\/people'/)
    assert.match(src, /label: 'Household', to: '\/households'/)
    assert.match(src, /label: 'Map', to: '\/map'/)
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

  it('already-housed people are skipped, never re-homed', () => {
    const src = codeOf('apps/web/server/api/people/bulk.post.ts')
    assert.match(src, /already belongs to a household/)
    assert.match(src, /already in a household/)
    assert.match(src, /freeRows/)
  })
})

describe('dashboard gender card links both lists', () => {
  const src = codeOf('apps/web/pages/people/dashboard.vue')

  it.skip('shows one card with two clickable figures', () => {
    assert.match(src, /Gender split/)
    assert.match(src, /to="\/people\?gender=male&status=all"/)
    assert.match(src, /to="\/people\?gender=female&status=all"/)
    assert.doesNotMatch(src, /label="Male"/)
    assert.doesNotMatch(src, /label="Female"/)
  })
})

describe('dashboard unlinked-people card', () => {
  it('links straight to the unlinked filter', () => {
    const src = codeOf('apps/web/pages/people/dashboard.vue')
    assert.match(src, /Not in a family/)
    assert.match(src, /to="\/people\?household=unlinked&status=all"/)
  })
})

describe('dashboard branch table pages five at a time', () => {
  it('paginates with previous and next arrows', () => {
    const src = codeOf('apps/web/pages/people/dashboard.vue')
    assert.match(src, /byBranchPage/)
    assert.match(src, /byBranchPageCount/)
    assert.match(src, /byBranchRows/)
    assert.match(src, /aria-label="Previous branch page"/)
    assert.match(src, /aria-label="Next branch page"/)
  })
})

describe('in-a-family filter on the people list', () => {
  it('the Family filter offers all, unlinked and linked', () => {
    const src = codeOf('apps/web/pages/people/index.vue')
    assert.match(src, /householdFilterOptions/)
    assert.match(src, /value: 'linked'/)
    assert.match(src, /In a family/)
  })

  it('the list route maps linked to a not-null household', () => {
    const src = codeOf('apps/web/server/api/people/index.get.ts')
    assert.match(src, /household === 'linked'/)
    assert.match(src, /\{ household: \{ _nnull: true \} \}/)
  })
})

describe('bulk create-household never re-homes', () => {
  it('housed people are skipped with a reason', () => {
    const src = codeOf('apps/web/server/api/people/bulk.post.ts')
    assert.match(src, /already in a household/)
    assert.match(src, /freeRows/)
  })

  it('a housed head is refused', () => {
    const src = codeOf('apps/web/server/api/people/bulk.post.ts')
    assert.match(
      src,
      /head.*already belongs to a household|already belongs to a household/,
    )
  })
})

describe('dashboard scope filter', () => {
  it('offers area, zone, branch, BSC and conference centre', () => {
    const src = codeOf('apps/web/components/ScopeFilter.vue')
    assert.match(src, /areas/)
    assert.match(src, /zones/)
    assert.match(src, /branches/)
    assert.match(src, /bscs/)
    assert.match(src, /centres/)
    assert.match(src, /\/api\/conference-centres/)
  })

  it('cascades downwards and prunes stale picks', () => {
    const src = codeOf('apps/web/components/ScopeFilter.vue')
    assert.match(src, /zoneOptions/)
    assert.match(src, /branchOptions/)
    assert.match(src, /centreOptions/)
    assert.match(src, /prune\(/)
  })

  it('the dashboard wires scope into map and recents', () => {
    const src = codeOf('apps/web/pages/people/dashboard.vue')
    assert.match(src, /ScopeFilter/)
    assert.match(src, /dashboardScope/)
    assert.match(src, /allowedBranchIds/)
    assert.match(src, /nodeInScope/)
    assert.match(src, /filteredRecentPeople/)
    assert.match(src, /filteredRecentHouseholds/)
  })
})

describe('conference centres list route', () => {
  it('is hierarchy-scoped like the BSC list', () => {
    const src = codeOf('apps/web/server/api/conference-centres.get.ts')
    assert.match(src, /requireCan\(scope, 'conference_centres', 'read'\)/)
    assert.match(src, /zoneScopeFilter/)
    assert.match(src, /sort: 'name'/)
  })
})
