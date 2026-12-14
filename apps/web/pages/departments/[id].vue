<script setup lang="ts">
import { COLLECTIONS, renderMarkdownSafe } from '@afc/shared'
import type { DepartmentDetail, Paginated, PersonRow } from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const route = useRoute()
const api = useApi()
const permissions = usePermissions()
const auth = useAuth()
const departmentId = String(route.params.id)
const showLink = ref(false)
const actionError = ref('')
const saving = ref(false)

const {
  data: department,
  pending,
  error,
  refresh,
} = await useAsyncData(`department-${departmentId}`, () =>
  api.get<DepartmentDetail>(`/api/departments/${departmentId}`),
)

interface DepartmentGuide {
  id: string
  department: string
  title: string
  body: string
  sort_order: number
  created_at: string
  updated_at: string
}

const {
  data: guidesResponse,
  pending: guidesPending,
  error: guidesError,
  refresh: refreshGuides,
} = await useAsyncData(`department-guides-${departmentId}`, () =>
  api.get<{ data: DepartmentGuide[] }>(`/api/departments/${departmentId}/guides`),
)

const guides = computed(() => guidesResponse.value?.data ?? [])

/**
 * Guides tab (AFC-800). Two tabs: Members | Guides. Guide reads are open
 * to every department reader; the editor is visible only to writers —
 * mirroring the API gate client-side: the departments update grant, or the
 * signed-in user holding an active leader link (matched by person id in the
 * already-loaded members list). The server enforces the same check, so this
 * is defence in depth, never authorisation.
 */
const guideTabs = [
  { label: 'Members', icon: 'i-lucide-users', slot: 'members' as const },
  { label: 'Guides', icon: 'i-lucide-book-open', slot: 'guides' as const },
]

const myPersonId = computed(() => auth.user.value?.personId ?? null)

const canEdit = computed(() => permissions.can(COLLECTIONS.peopleDepartments, 'create'))
const canManageDept = computed(() => permissions.can(COLLECTIONS.departments, 'update'))

const showEditDept = ref(false)
const categoryOptions = [
  { label: 'Group', value: 'group' },
  { label: 'Worship', value: 'worship' },
  { label: 'Welfare', value: 'welfare' },
  { label: 'Outreach', value: 'outreach' },
  { label: 'Children', value: 'children' },
  { label: 'Media', value: 'media' },
  { label: 'Ushering', value: 'ushering' },
  { label: 'Admin', value: 'admin' },
  { label: 'Teens', value: 'teens' },
  { label: 'Youth', value: 'youth' },
]

const { data: editAreaRows } = await useAsyncData('dept-edit-areas', () =>
  api.get<Array<{ id: string; name: string }>>('/api/areas'),
)
const editAreaOptions = computed(() =>
  (editAreaRows.value ?? []).map((row) => ({ label: row.name, value: String(row.id) })),
)
const { data: editBranchRows } = await useAsyncData('dept-edit-branches', () =>
  api.get<Array<{ id: string; name: string }>>('/api/branches'),
)
const editBranchOptions = computed(() => [
  { label: 'Area-wide (no branch)', value: '' },
  ...(editBranchRows.value ?? []).map((row) => ({
    label: row.name,
    value: String(row.id),
  })),
])

const { data: editZoneRows } = await useAsyncData('dept-edit-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones'),
)
const editZoneOptions = computed(() => [
  { label: 'No zone (area-wide)', value: '' },
  ...(editZoneRows.value ?? []).map((row) => ({
    label: row.name,
    value: String(row.id),
  })),
])

const { data: parentDeptRows } = await useAsyncData('dept-parent-options', () =>
  api.get<{ data: Array<Record<string, unknown>> }>('/api/departments?limit=100'),
)
const parentDeptOptions = computed(() =>
  (parentDeptRows.value?.data ?? [])
    .filter((row) => String(row.id) !== departmentId)
    .map((row) => ({
      label: `${String(row.name ?? '')} (${String(row.department_type ?? '')})`,
      value: String(row.id),
    })),
)

function openEditDept(): void {
  editDeptForm.value = {
    name: department.value?.name ?? '',
    code: (department.value?.code as string | null) ?? '',
    department_type: department.value?.department_type ?? 'group',
    branch: (department.value?.branch as string | null) ?? '',
    zone: (department.value?.zone as string | null) ?? '',
    area: (department.value?.area as string | null) ?? '',
    parent_department: (department.value?.parent_department as string | null) ?? '',
    description: (department.value?.description as string | null) ?? '',
    status: department.value?.status ?? 'active',
  }
  editDeptError.value = ''
  showEditDept.value = true
}

const showArchiveDept = ref(false)
const editDeptForm = ref({
  name: '',
  code: '',
  department_type: 'group',
  branch: '',
  zone: '',
  area: '',
  parent_department: '',
  description: '',
  status: 'active' as string,
})
const editDeptError = ref('')
const editDeptSaving = ref(false)
const archiveReason = ref('')
const archiveError = ref('')
const archiveSaving = ref(false)

async function saveEditDept(): Promise<void> {
  editDeptError.value = ''
  if (editDeptForm.value.name.trim() === '') {
    editDeptError.value = 'Name the department.'
    return
  }
  editDeptSaving.value = true
  try {
    await api.patch(`/api/departments/${departmentId}`, {
      name: editDeptForm.value.name.trim(),
      code:
        editDeptForm.value.code.trim() === ''
          ? undefined
          : editDeptForm.value.code.trim().toUpperCase(),
      department_type: editDeptForm.value.department_type,
      branch: editDeptForm.value.branch === '' ? null : editDeptForm.value.branch,
      zone:
        editDeptForm.value.branch === ''
          ? editDeptForm.value.zone === ''
            ? null
            : editDeptForm.value.zone
          : null,
      parent_department:
        editDeptForm.value.parent_department === ''
          ? null
          : editDeptForm.value.parent_department,
      area:
        editDeptForm.value.branch === '' &&
        editDeptForm.value.zone === '' &&
        editDeptForm.value.area !== ''
          ? editDeptForm.value.area
          : null,
      description:
        editDeptForm.value.description.trim() === ''
          ? null
          : editDeptForm.value.description.trim(),
      status: editDeptForm.value.status,
    })
    showEditDept.value = false
    await refresh()
  } catch (cause) {
    editDeptError.value =
      (cause as { message?: string }).message ?? 'Could not save the department.'
  } finally {
    editDeptSaving.value = false
  }
}

async function confirmArchiveDept(): Promise<void> {
  archiveError.value = ''
  archiveSaving.value = true
  try {
    await api.post(`/api/departments/${departmentId}/archive`, {
      ...(archiveReason.value.trim() ? { reason: archiveReason.value.trim() } : {}),
    })
    showArchiveDept.value = false
    archiveReason.value = ''
    await refresh()
  } catch (cause) {
    archiveError.value =
      (cause as { message?: string }).message ?? 'Could not archive the department.'
  } finally {
    archiveSaving.value = false
  }
}
const canUnlink = computed(() => permissions.can(COLLECTIONS.peopleDepartments, 'update'))
const canWriteGuides = computed(
  () =>
    permissions.can(COLLECTIONS.departments, 'update') ||
    (myPersonId.value !== null &&
      (department.value?.members ?? []).some(
        (member) => member.id === myPersonId.value && member.role === 'leader',
      )),
)

const showGuideForm = ref(false)
const editingGuide = ref<DepartmentGuide | null>(null)
const guideForm = ref({ title: '', body: '', sort_order: 0 })
const guideSaving = ref(false)
const guideError = ref('')

function guideHtml(guide: DepartmentGuide): string {
  return renderMarkdownSafe(String(guide.body ?? ''))
}

function openNewGuide(): void {
  editingGuide.value = null
  guideForm.value = { title: '', body: '', sort_order: guides.value.length }
  guideError.value = ''
  showGuideForm.value = true
}

function openEditGuide(guide: DepartmentGuide): void {
  editingGuide.value = guide
  guideForm.value = { title: guide.title, body: guide.body, sort_order: guide.sort_order }
  guideError.value = ''
  showGuideForm.value = true
}

async function saveGuide(): Promise<void> {
  guideSaving.value = true
  guideError.value = ''
  try {
    const payload = {
      title: guideForm.value.title,
      body: guideForm.value.body,
      sort_order: Number(guideForm.value.sort_order),
    }
    if (editingGuide.value) {
      await api.patch(
        `/api/departments/${departmentId}/guides/${editingGuide.value.id}`,
        payload,
      )
    } else {
      await api.post(`/api/departments/${departmentId}/guides`, payload)
    }
    showGuideForm.value = false
    editingGuide.value = null
    await refreshGuides()
  } catch (cause) {
    guideError.value =
      (cause as { message?: string }).message ?? 'Could not save the guide'
  } finally {
    guideSaving.value = false
  }
}

const memberIds = computed(
  () => new Set((department.value?.members ?? []).map((member) => member.id)),
)

/** Leadership roles for the left-rail panel (leader first). */
const ROLE_ORDER: Record<string, number> = {
  leader: 0,
  assistant: 1,
  treasurer: 2,
  secretary: 3,
}
const leadershipMembers = computed(() =>
  (department.value?.members ?? [])
    .filter((member) => member.role !== 'member')
    .sort(
      (a, b) =>
        (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) ||
        a.display_name.localeCompare(b.display_name),
    ),
)

const roleChanging = ref<string | null>(null)
/** Change a member's junction role in place — no unlink/relink needed.
 *  The server demotes/promotes leader rows and syncs leader_person. */
async function changeMemberRole(personId: string, role: string): Promise<void> {
  const member = (department.value?.members ?? []).find((m) => m.id === personId)
  if (!member || member.role === role) return
  roleChanging.value = personId
  actionError.value = ''
  try {
    await api.post(`/api/departments/${departmentId}/members`, { person: personId, role })
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not change that role'
  } finally {
    roleChanging.value = null
  }
}

const linkSearch = ref('')
const linkResults = ref<PersonRow[]>([])
const linkPending = ref(false)
const linkRole = ref('member')
const roleOptions = [
  { label: 'Member', value: 'member' },
  { label: 'Leader', value: 'leader' },
  { label: 'Assistant', value: 'assistant' },
  { label: 'Treasurer', value: 'treasurer' },
  { label: 'Secretary', value: 'secretary' },
]
let linkTimer: ReturnType<typeof setTimeout> | undefined
watch(linkSearch, (value: string) => {
  clearTimeout(linkTimer)
  linkTimer = setTimeout(() => void searchPeople(value.trim()), 300)
})

async function searchPeople(term: string): Promise<void> {
  linkResults.value = []
  if (term.length < 2) return
  linkPending.value = true
  try {
    const response = await api.get<Paginated<PersonRow>>('/api/people', {
      query: { search: term, limit: 8, status: 'active' },
    })
    linkResults.value = response.data.filter((person) => !memberIds.value.has(person.id))
  } catch {
    linkResults.value = []
  } finally {
    linkPending.value = false
  }
}

async function linkMember(personId: string): Promise<void> {
  saving.value = true
  actionError.value = ''
  try {
    await api.post(`/api/departments/${departmentId}/members`, {
      person: personId,
      role: linkRole.value,
    })
    showLink.value = false
    linkSearch.value = ''
    linkResults.value = []
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not link that member'
  } finally {
    saving.value = false
  }
}

async function unlinkMember(personId: string): Promise<void> {
  saving.value = true
  actionError.value = ''
  try {
    await api.remove(`/api/departments/${departmentId}/members`, {
      query: { person: personId },
    })
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not unlink that member'
  } finally {
    saving.value = false
  }
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

/* ---- Leader assignment (board request Dec 2026): search people, PATCH
 * leader_person (the patch route validates scope and stamps the audit). ---- */
const canUpdate = computed(() => permissions.can(COLLECTIONS.departments, 'update'))
const leaderDraft = ref<string | null>(department.value?.leader_person ?? null)
const leaderError = ref('')
const leaderSaved = ref('')
const leaderPending = ref(false)
const leaderOptions = ref<Array<{ label: string; value: string }>>([
  ...(department.value?.leader_person && department.value?.leader_name
    ? [
        {
          label: department.value.leader_name,
          value: String(department.value.leader_person),
        },
      ]
    : []),
])
let leaderTimer: ReturnType<typeof setTimeout> | undefined

const leaderLabel = (p: PersonRow): string => {
  const name = `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Unnamed'
  // Staff identify workers by register number — show it when present so
  // "4481" finds Ayoola Ojo without guessing.
  const workerId = (p as unknown as { hq_worker_id?: string | null }).hq_worker_id
  return workerId ? `${name} (#${workerId})` : name
}

async function searchLeader(term: string): Promise<void> {
  clearTimeout(leaderTimer)
  leaderTimer = setTimeout(async () => {
    if (term.length < 2) return
    leaderPending.value = true
    try {
      const isWorkerId = /^\d+$/.test(term)
      const response = await api.get<Paginated<PersonRow>>('/api/people', {
        query: isWorkerId
          ? { hq_worker_id: term, limit: 25, status: 'active' }
          : { search: term, limit: 25, status: 'active' },
      })
      leaderOptions.value = response.data.map((person) => ({
        label: leaderLabel(person),
        value: person.id,
      }))
    } catch {
      leaderOptions.value = []
    } finally {
      leaderPending.value = false
    }
  }, 300)
}

async function saveLeader(personId: string | null): Promise<void> {
  leaderError.value = ''
  leaderSaved.value = ''
  if (!personId || personId === (department.value?.leader_person ?? null)) return
  try {
    await api.patch(`/api/departments/${departmentId}`, { leader_person: personId })
    leaderSaved.value = 'Leader updated.'
    await refresh()
  } catch (cause) {
    leaderError.value =
      (cause as { message?: string }).message ?? 'Could not update the leader'
  }
}
</script>

<template>
  <div>
    <div class="mb-4">
      <UButton
        to="/departments"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-arrow-left"
        label="Back to departments"
      />
    </div>

    <div v-if="pending" class="flex justify-center py-16">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      title="Could not load this department"
      :description="error.message"
    />

    <template v-else-if="department">
      <PageHeader
        :title="department.name"
        :description="`${department.member_count} member${department.member_count === 1 ? '' : 's'} · ${department.branch_name || 'Area-wide'} · ${department.department_type}`"
      />

      <UAlert
        v-if="actionError"
        class="mb-4"
        color="error"
        variant="subtle"
        :description="actionError"
      />

      <div class="grid gap-6 xl:grid-cols-3">
        <div class="space-y-4">
          <UCard>
            <template #header>
              <div class="flex items-center justify-between">
                <h2 class="text-base font-semibold" tabindex="-1">Details</h2>
                <div v-if="canManageDept" class="flex gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEditDept"
                  />
                  <UButton
                    v-if="department.status === 'active'"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-archive"
                    label="Archive"
                    @click="showArchiveDept = true"
                  />
                </div>
              </div>
            </template>
            <dl class="space-y-3 text-sm">
              <div class="flex justify-between gap-4">
                <dt class="text-gray-500 dark:text-gray-400">Leader</dt>
                <dd class="text-right">
                  <template v-if="canUpdate">
                    <div class="inline-flex flex-col items-end gap-1">
                      <USelectMenu
                        v-model="leaderDraft"
                        :items="leaderOptions"
                        :loading="leaderPending"
                        searchable
                        ignore-filter
                        value-key="value"
                        label-key="label"
                        placeholder="Search people or worker ID (e.g. 4481)…"
                        class="w-64"
                        @update:search-term="searchLeader"
                        @update:model-value="saveLeader"
                      />
                      <span v-if="leaderError" class="text-xs text-red-600">{{
                        leaderError
                      }}</span>
                      <span v-if="leaderSaved" class="text-xs text-green-700">{{
                        leaderSaved
                      }}</span>
                    </div>
                  </template>
                  <template v-else>{{ department.leader_name || '—' }}</template>
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-gray-500 dark:text-gray-400">Branch</dt>
                <dd class="text-right">{{ department.branch_name || 'Area-wide' }}</dd>
              </div>
              <div v-if="department.parent_name" class="flex justify-between gap-4">
                <dt class="text-gray-500 dark:text-gray-400">Level above</dt>
                <dd class="text-right">
                  <NuxtLink
                    v-if="department.parent_department"
                    :to="`/departments/${department.parent_department}`"
                    class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                  >
                    {{ department.parent_name }}
                  </NuxtLink>
                  <span v-else>{{ department.parent_name }}</span>
                </dd>
              </div>
              <div v-if="department.children.length > 0">
                <dt class="text-gray-500 dark:text-gray-400">Lower-level departments</dt>
                <ul class="mt-1 space-y-1 text-right">
                  <li v-for="child in department.children" :key="child.id">
                    <NuxtLink
                      :to="`/departments/${child.id}`"
                      class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                    >
                      {{ child.name }}
                    </NuxtLink>
                    <span class="text-xs text-gray-500 dark:text-gray-400">
                      ·
                      {{
                        child.branch_name
                          ? `Branch · ${child.branch_name}`
                          : child.zone_name
                            ? `Zone · ${child.zone_name}`
                            : 'Area-wide'
                      }}
                    </span>
                  </li>
                </ul>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-gray-500 dark:text-gray-400">Status</dt>
                <dd>
                  <UBadge
                    :color="department.status === 'active' ? 'success' : 'neutral'"
                    variant="subtle"
                  >
                    {{ department.status }}
                  </UBadge>
                </dd>
              </div>
            </dl>
            <p
              v-if="department.description"
              class="mt-4 border-t border-gray-100 pt-4 text-sm whitespace-pre-line dark:border-gray-800"
            >
              {{ department.description }}
            </p>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Leadership</h2>
            </template>
            <p v-if="leadershipMembers.length === 0" class="text-sm text-gray-500">
              No leader, assistant, treasurer or secretary yet — promote a member from the
              Members tab.
            </p>
            <ul v-else class="space-y-2 text-sm">
              <li
                v-for="leader in leadershipMembers"
                :key="leader.id"
                class="flex items-center justify-between gap-2"
              >
                <div class="min-w-0">
                  <NuxtLink
                    :to="`/people/${leader.id}`"
                    class="font-medium text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                  >
                    {{ leader.display_name }}
                  </NuxtLink>
                  <p class="text-xs text-gray-500 dark:text-gray-400">
                    {{ deptScopeText
                    }}<span v-if="leader.scope_branch_name && !department.branch_name">
                      · {{ leader.scope_branch_name }}</span
                    >
                  </p>
                </div>
                <UBadge
                  :color="leader.role === 'leader' ? 'primary' : 'neutral'"
                  variant="subtle"
                  class="capitalize"
                >
                  {{ leader.role }}
                </UBadge>
              </li>
            </ul>
          </UCard>
        </div>

        <div class="xl:col-span-2">
          <UTabs :items="guideTabs">
            <template #members>
              <UCard>
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">Members</h2>
                    <UButton
                      v-if="canEdit"
                      size="sm"
                      icon="i-lucide-user-plus"
                      label="Link member"
                      @click="showLink = true"
                    />
                  </div>
                </template>
                <EmptyState
                  v-if="department.members.length === 0"
                  title="No members linked yet"
                  description="Link people into this department. Re-linking a past member reactivates their row instead of creating a duplicate."
                />
                <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                  <li
                    v-for="member in department.members"
                    :key="member.id"
                    class="flex items-center justify-between gap-3 py-3"
                  >
                    <div class="min-w-0">
                      <NuxtLink
                        :to="`/people/${member.id}`"
                        class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                      >
                        {{ member.display_name }}
                      </NuxtLink>
                      <p class="text-xs text-gray-500 dark:text-gray-400">
                        {{ deptScopeText
                        }}<span
                          v-if="member.scope_branch_name && !department.branch_name"
                        >
                          · {{ member.scope_branch_name }}</span
                        >
                        · joined {{ formatDate(member.joined_at) }}
                      </p>
                    </div>
                    <div class="flex shrink-0 items-center gap-2">
                      <USelect
                        v-if="canEdit"
                        :model-value="member.role"
                        :items="roleOptions"
                        size="xs"
                        class="w-36"
                        :loading="roleChanging === member.id"
                        :aria-label="`Change role for ${member.display_name}`"
                        @update:model-value="
                          (v: string) => changeMemberRole(member.id, v)
                        "
                      />
                      <UBadge
                        v-else
                        :color="member.role === 'leader' ? 'primary' : 'neutral'"
                        variant="subtle"
                        class="capitalize"
                      >
                        {{ member.role }}
                      </UBadge>
                      <UButton
                        v-if="canUnlink"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        icon="i-lucide-unlink"
                        aria-label="Unlink member"
                        :disabled="saving"
                        @click="unlinkMember(member.id)"
                      />
                    </div>
                  </li>
                </ul>
              </UCard>
            </template>

            <template #guides>
              <UCard>
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">
                      Guides ({{ guides.length }})
                    </h2>
                    <UButton
                      v-if="canWriteGuides"
                      size="sm"
                      icon="i-lucide-plus"
                      label="New guide"
                      @click="openNewGuide"
                    />
                  </div>
                </template>

                <p class="mb-3 text-sm text-gray-500 dark:text-gray-400">
                  Guides are this department’s how-to documents — arrival times, seating
                  or visit protocol, checklists for event days, who to call when. Leaders
                  write them once; every member can read them here whenever they need the
                  standard way of doing something.
                </p>

                <div v-if="guidesPending" class="flex justify-center py-8">
                  <UIcon
                    name="i-lucide-loader-circle"
                    class="size-5 animate-spin text-gray-400"
                  />
                </div>

                <UAlert
                  v-else-if="guidesError"
                  color="error"
                  variant="subtle"
                  title="Could not load the guides"
                  :description="guidesError.message"
                />
                <EmptyState
                  v-else-if="guides.length === 0"
                  title="No guides yet"
                  description="Guides are ordered instructions for this department. Editors and department leaders can add the first one."
                />

                <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                  <li
                    v-for="guide in guides"
                    :key="guide.id"
                    class="py-4 first:pt-0 last:pb-0"
                  >
                    <div class="flex items-start justify-between gap-3">
                      <div class="min-w-0">
                        <h3 class="font-medium text-gray-900 dark:text-white">
                          {{ guide.title }}
                        </h3>
                        <p class="text-xs text-gray-500 dark:text-gray-400">
                          Updated {{ formatDate(guide.updated_at) }}
                        </p>
                      </div>
                      <UButton
                        v-if="canWriteGuides"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        icon="i-lucide-pencil"
                        aria-label="Edit guide"
                        @click="openEditGuide(guide)"
                      />
                    </div>
                    <!-- guideHtml comes from the shared XSS-safe renderer
                      (escape-first, allowlisted tags), never from raw user HTML. -->
                    <!-- eslint-disable-next-line vue/no-v-html -->
                    <div class="markdown-body mt-2 text-sm" v-html="guideHtml(guide)" />
                  </li>
                </ul>
              </UCard>
            </template>
          </UTabs>
        </div>
      </div>

      <UModal
        :dismissible="false"
        :open="showLink"
        title="Link a member"
        description="Search active people, pick a junction role, then link."
        @update:open="showLink = $event"
      >
        <template #body>
          <div class="space-y-4">
            <UFormField label="Role">
              <USelect v-model="linkRole" :items="roleOptions" class="w-full" />
            </UFormField>
            <UInput
              v-model="linkSearch"
              icon="i-lucide-search"
              placeholder="Type at least two letters of a name"
              aria-label="Search people to link"
            />
          </div>
          <div v-if="linkPending" class="mt-4 flex justify-center py-4">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-5 animate-spin text-gray-400"
            />
          </div>
          <ul
            v-else-if="linkResults.length > 0"
            class="mt-4 divide-y divide-gray-100 dark:divide-gray-800"
          >
            <li
              v-for="person in linkResults"
              :key="person.id"
              class="flex items-center justify-between gap-3 py-2"
            >
              <span class="text-sm">
                {{
                  person.preferred_name ||
                  [person.first_name, person.last_name].filter(Boolean).join(' ')
                }}
              </span>
              <UButton
                size="xs"
                label="Link"
                :disabled="saving"
                @click="linkMember(person.id)"
              />
            </li>
          </ul>
          <p
            v-else-if="linkSearch.trim().length >= 2"
            class="mt-4 text-sm text-gray-500 dark:text-gray-400"
          >
            No matching people outside this department.
          </p>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        :open="showGuideForm"
        :title="editingGuide ? 'Edit guide' : 'New guide'"
        description="Guides are ordered Markdown instructions for this department."
        @update:open="showGuideForm = $event"
      >
        <template #body>
          <div class="space-y-4">
            <UFormField label="Title" required>
              <UInput
                v-model="guideForm.title"
                placeholder="Name the guide"
                aria-label="Guide title"
              />
            </UFormField>
            <MinutesBodyEditor
              v-model="guideForm.body"
              textarea-id="guide-body"
              label="Body"
              hint="Markdown instructions for this department."
              :rows="8"
            />
            <UFormField label="Order" hint="Lower sorts first">
              <UInput
                v-model="guideForm.sort_order"
                type="number"
                min="0"
                max="9999"
                aria-label="Guide sort order"
              />
            </UFormField>
          </div>
          <UAlert
            v-if="guideError"
            class="mt-4"
            color="error"
            variant="subtle"
            :description="guideError"
          />
        </template>
        <template #footer>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showGuideForm = false"
            />
            <UButton label="Save guide" :loading="guideSaving" @click="saveGuide" />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="showEditDept"
        title="Edit department"
        description="Name, code, category, placement, description and status. Branch departments appear under their zone and area automatically."
      >
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UAlert
              v-if="editDeptError"
              class="sm:col-span-2"
              color="error"
              variant="subtle"
              :description="editDeptError"
            />
            <UFormField label="Name" required>
              <UInput v-model="editDeptForm.name" class="w-full" />
            </UFormField>
            <UFormField label="Category">
              <USelect
                v-model="editDeptForm.department_type"
                :items="categoryOptions"
                class="w-full"
                aria-label="Department category"
              />
            </UFormField>
            <UFormField label="Code">
              <UInput
                v-model="editDeptForm.code"
                class="w-full uppercase"
                aria-label="Department code"
              />
            </UFormField>
            <UFormField
              label="Branch"
              hint="Branch departments roll up into their zone and area automatically. Leave area-wide to span the area."
            >
              <EntitySelect
                v-model="editDeptForm.branch"
                :items="editBranchOptions"
                placeholder="Area-wide (no branch)"
                class="w-full"
                aria-label="Department branch"
              />
            </UFormField>
            <UFormField
              v-if="editDeptForm.branch === ''"
              label="Zone"
              hint="Zone placement spans this zone's branches. Leave as no zone for area-wide."
            >
              <EntitySelect
                v-model="editDeptForm.zone"
                :items="editZoneOptions"
                placeholder="No zone (area-wide)"
                class="w-full"
                aria-label="Department zone"
              />
            </UFormField>
            <UFormField
              v-if="editDeptForm.branch === '' && editDeptForm.zone === ''"
              label="Area"
            >
              <EntitySelect
                v-model="editDeptForm.area"
                :items="editAreaOptions"
                placeholder="Select area…"
                class="w-full"
                aria-label="Department area"
              />
            </UFormField>
            <UFormField
              label="Parent department (level above)"
              hint="Link this branch department to its zone department, and that zone department to the area department."
            >
              <EntitySelect
                v-model="editDeptForm.parent_department"
                :items="parentDeptOptions"
                placeholder="No parent department"
                class="w-full"
                aria-label="Parent department"
              />
            </UFormField>
            <UFormField label="Status">
              <USelect
                v-model="editDeptForm.status"
                :items="[
                  { label: 'Active', value: 'active' },
                  { label: 'Inactive', value: 'inactive' },
                ]"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Description" class="sm:col-span-2">
              <UTextarea v-model="editDeptForm.description" class="w-full" :rows="3" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showEditDept = false"
            />
            <UButton label="Save" :loading="editDeptSaving" @click="saveEditDept" />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="showArchiveDept"
        title="Archive department"
        description="Archiving flips the status to inactive. The row and its member history stay — nothing is deleted."
      >
        <template #body>
          <div class="space-y-4">
            <UAlert
              v-if="archiveError"
              color="error"
              variant="subtle"
              :description="archiveError"
            />
            <UFormField label="Reason (optional)">
              <UInput v-model="archiveReason" class="w-full" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showArchiveDept = false"
            />
            <UButton
              color="error"
              label="Archive"
              :loading="archiveSaving"
              @click="confirmArchiveDept"
            />
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>
