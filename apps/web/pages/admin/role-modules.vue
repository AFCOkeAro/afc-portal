<script setup lang="ts">
/**
 * Role modules admin: choose which modules each positional role may open.
 * Separate mappings for Youth roles (Youth Leader, Secretary, C&E, POCs),
 * Department roles and Group roles. Every role starts with zero modules until
 * ticked here. Area youth leaders/overseers always get every Youth module.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()

interface RoleDef {
  key: string
  label: string
  description: string
  custom?: boolean
}
interface ModuleDef {
  key: string
  label: string
  description: string
  icon: string
}
type ScopeKind =
  'youth' | 'department' | 'group' | 'outreach' | 'treasurer' | 'usher' | 'ministry'

interface ScopeRow {
  kind: ScopeKind
  label: string
  roles: RoleDef[]
  modules: ModuleDef[]
  selected: Record<string, string[]>
}
interface ActiveCounts {
  department: { leader: number; assistant: number }
  group: { leader: number; assistant: number }
}
interface Payload {
  data: { scopes: ScopeRow[]; activeCounts?: ActiveCounts }
}

const { data, pending, error, refresh } = await useAsyncData('admin-role-modules', () =>
  api.get<Payload>('/api/admin/role-modules'),
)
const scopes = computed<ScopeRow[]>(() => data.value?.data?.scopes ?? [])
const activeCounts = computed<ActiveCounts | null>(
  () => data.value?.data?.activeCounts ?? null,
)
const STARTER_SETS: Record<'department' | 'group', Record<string, string[]>> = {
  department: {
    leader: ['overview', 'members', 'celebrations', 'announcements', 'purse', 'guides'],
    assistant: ['overview', 'members', 'announcements'],
  },
  group: {
    leader: ['overview', 'members', 'celebrations', 'announcements', 'purse', 'guides'],
    assistant: ['overview', 'members', 'announcements'],
  },
}
const unconfiguredActiveCount = computed(() => {
  const scope = activeScope.value
  const kind = scope?.kind
  if (!scope || !activeCounts.value || (kind !== 'department' && kind !== 'group')) {
    return 0
  }
  const counts = activeCounts.value[kind]
  let total = 0
  for (const roleKey of ['leader', 'assistant'] as const) {
    if ((selected.value[kind]?.[roleKey] ?? []).length === 0) {
      total += counts[roleKey]
    }
  }
  return total
})
const activeKind = ref<ScopeKind>('youth')
const activeScope = computed<ScopeRow | null>(
  () => scopes.value.find((scope: ScopeRow) => scope.kind === activeKind.value) ?? null,
)
const addRoleHeading = computed(() => {
  const label = activeScope.value?.label ?? 'Youth roles'
  return `${label.replace(/ roles$/, '').toLowerCase()}`
})
const addRoleHint = computed(() => {
  if (activeScope.value?.kind === 'department') {
    return 'Create a custom role such as “Facilitators”, tick its modules below, then assign it on any department/group Members tab.'
  }
  if (activeScope.value?.kind === 'group') {
    return 'Create a custom role such as “Group Coordinator”, tick its modules below, then assign it on any group Members tab.'
  }
  if (activeScope.value?.kind === 'outreach') {
    return 'Tick modules for Area Coordinator, Zone Strategy & Planning, Zone Secretariat & Services and Branch Leader. Grants follow the church profile worker roles.'
  }
  if (activeScope.value?.kind === 'treasurer') {
    return 'Tick modules for Branch, Zone and Area Treasurer. Grants follow the church profile Treasurer appointment at each scope. Assistant Treasurer defaults to Weekly Remittances & Cash Certificate only.'
  }
  if (activeScope.value?.kind === 'usher') {
    return 'Usher roles come from the church profile Usher appointment at branch, zone or area level. Weekly attendance is enabled by default; Assistant Usher defaults to weekly attendance only.'
  }
  if (activeScope.value?.kind === 'ministry') {
    return 'Ministry roles come from live church leadership: branch/zone pastors, area overseer and current branch/zone/area secretary appointments. Reports is enabled by default.'
  }
  return 'Create a custom role such as “Facilitators”, tick its modules below, then assign it on Youth Officers.'
})
const selected = ref<Record<string, Record<string, string[]>>>({})
const saving = ref(false)
const message = ref('')
const saveError = ref('')
const newRoleLabel = ref('')
const newRoleDescription = ref('')
const addingRole = ref(false)
const addRoleError = ref('')

watch(
  scopes,
  (rows: ScopeRow[]) => {
    const next: Record<string, Record<string, string[]>> = {}
    for (const scope of rows) {
      next[scope.kind] = Object.fromEntries(
        scope.roles.map((role: RoleDef) => [
          role.key,
          [...(scope.selected?.[role.key] ?? [])],
        ]),
      )
    }
    selected.value = next
  },
  { immediate: true },
)

function hasModule(kind: string, roleKey: string, moduleKey: string): boolean {
  return (selected.value[kind]?.[roleKey] ?? []).includes(moduleKey)
}
function toggleModule(kind: string, roleKey: string, moduleKey: string): void {
  const current = selected.value[kind]?.[roleKey] ?? []
  const next = current.includes(moduleKey)
    ? current.filter((entry: string) => entry !== moduleKey)
    : [...current, moduleKey]
  selected.value = {
    ...selected.value,
    [kind]: { ...(selected.value[kind] ?? {}), [roleKey]: next },
  }
  message.value = ''
  saveError.value = ''
}
function selectAll(kind: string, roleKey: string): void {
  const scope = scopes.value.find((entry: ScopeRow) => entry.kind === kind)
  const next = scope?.modules.map((module: ModuleDef) => module.key) ?? []
  selected.value = {
    ...selected.value,
    [kind]: { ...(selected.value[kind] ?? {}), [roleKey]: next },
  }
}
function clearAll(kind: string, roleKey: string): void {
  selected.value = {
    ...selected.value,
    [kind]: { ...(selected.value[kind] ?? {}), [roleKey]: [] },
  }
}
function applyStarterSet(): void {
  const scope = activeScope.value
  if (!scope || (scope.kind !== 'department' && scope.kind !== 'group')) return
  const kind = scope.kind as 'department' | 'group'
  const starter = STARTER_SETS[kind]
  const next: Record<string, string[]> = { ...(selected.value[kind] ?? {}) }
  const modules = scope.modules as ModuleDef[]
  for (const role of scope.roles as RoleDef[]) {
    const preset =
      role.key === 'leader' || role.key === 'assistant' ? starter[role.key] : null
    if (!preset) continue
    const allowed = new Set(modules.map((module: ModuleDef) => module.key))
    next[role.key] = preset.filter((key: string) => allowed.has(key))
  }
  selected.value = { ...selected.value, [kind]: next }
  message.value =
    'Leader and Assistant starter modules selected — review and Save to apply.'
  saveError.value = ''
}
async function addScopeRole(): Promise<void> {
  addRoleError.value = ''
  message.value = ''
  const scope = activeScope.value
  if (!scope) return
  if (!newRoleLabel.value.trim()) {
    addRoleError.value = `Enter a ${scope.kind} role name (for example Facilitators).`
    return
  }
  addingRole.value = true
  try {
    const response = await api.post<{ data: { role: RoleDef } }>(
      '/api/admin/role-modules/roles',
      {
        scope_kind: scope.kind,
        label: newRoleLabel.value.trim(),
        description: newRoleDescription.value.trim() || null,
      },
    )
    message.value = `${scope.label} role "${response.data.role.label}" added. Tick its modules and save.`
    newRoleLabel.value = ''
    newRoleDescription.value = ''
    await refresh()
  } catch (cause) {
    addRoleError.value =
      (cause as { message?: string })?.message ?? `Could not add ${scope.kind} role`
  } finally {
    addingRole.value = false
  }
}

async function saveScope(): Promise<void> {
  const scope = activeScope.value
  if (!scope) return
  saving.value = true
  message.value = ''
  saveError.value = ''
  try {
    await api.put('/api/admin/role-modules', {
      scope_kind: scope.kind,
      roles: selected.value[scope.kind] ?? {},
    })
    message.value = `${scope.label} saved.`
    await refresh()
  } catch (cause) {
    saveError.value =
      (cause as { message?: string })?.message ?? 'Could not save role modules'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <UButton
        to="/admin/roles"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-arrow-left"
        label="Roles & permissions"
      />
      <UButton
        class="ml-auto"
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-refresh-cw"
        label="Refresh"
        @click="refresh()"
      />
    </div>

    <PageHeader
      title="Role modules"
      description="Choose which modules each Youth, Department and Group role may open — plus Outreach & AVS, Treasurer, Usher and Pastor & Secretary roles. Access is set by role, not per person, and starts at zero for every role until you tick and save its modules. You can add custom Youth, Department and Group roles such as Facilitators below, then assign them on Youth Officers or department/group memberships. Outreach roles come from church profile worker roles; treasurer, usher and ministry roles come from current leadership appointments at branch, zone or area level. Area youth leaders and area overseers always have every Youth module."
    />

    <UAlert
      v-if="error"
      class="mt-4"
      color="error"
      variant="subtle"
      title="Could not load role modules"
      :description="error.message"
    />
    <div v-else-if="pending" class="mt-8 flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <template v-else>
      <div
        class="mt-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
      >
        <UButton
          v-for="scope in scopes"
          :key="scope.kind"
          size="xs"
          :color="activeKind === scope.kind ? 'primary' : 'neutral'"
          :variant="activeKind === scope.kind ? 'solid' : 'ghost'"
          :label="scope.label"
          @click="activeKind = scope.kind"
        />
      </div>

      <template v-if="activeScope">
        <UCard
          v-if="['youth', 'department', 'group'].includes(activeScope.kind)"
          class="mt-4"
        >
          <template #header>
            <div>
              <h2 class="text-base font-semibold">Add a {{ addRoleHeading }} role</h2>
              <p class="text-xs text-gray-500">{{ addRoleHint }}</p>
            </div>
          </template>
          <div class="flex flex-wrap items-end gap-2">
            <UFormField label="Role name" required>
              <UInput
                v-model="newRoleLabel"
                class="w-56"
                :placeholder="
                  activeScope.kind === 'group'
                    ? 'e.g. Group Coordinator'
                    : 'e.g. Facilitators'
                "
                :aria-label="`New ${activeScope.kind} role name`"
              />
            </UFormField>
            <UFormField label="Description (optional)">
              <UInput
                v-model="newRoleDescription"
                class="w-72"
                placeholder="Coaching class facilitators"
                :aria-label="`New ${activeScope.kind} role description`"
              />
            </UFormField>
            <UButton
              icon="i-lucide-plus"
              label="Add role"
              :loading="addingRole"
              @click="addScopeRole()"
            />
          </div>
          <p v-if="addRoleError" class="mt-2 text-sm text-red-600">{{ addRoleError }}</p>
        </UCard>

        <UAlert
          v-if="unconfiguredActiveCount > 0"
          class="mt-4"
          color="warning"
          variant="subtle"
          :title="`${unconfiguredActiveCount} active Leader/Assistant member(s) currently have no modules enabled`"
          description="Select modules below (or apply the starter set) and Save. Until then those members will see an empty portal module list."
        />

        <div class="mt-4 space-y-4">
          <UCard v-for="role in activeScope.roles" :key="role.key">
            <template #header>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <h2 class="text-base font-semibold">{{ role.label }}</h2>
                    <UBadge v-if="role.custom" color="info" variant="subtle" size="xs">
                      Custom
                    </UBadge>
                  </div>
                  <p class="text-xs text-gray-500">{{ role.description }}</p>
                </div>
                <div class="flex gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    label="Select all"
                    @click="selectAll(activeScope.kind, role.key)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    label="Clear"
                    @click="clearAll(activeScope.kind, role.key)"
                  />
                </div>
              </div>
            </template>
            <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <label
                v-for="module in activeScope.modules"
                :key="module.key"
                class="flex cursor-pointer items-start gap-2 rounded-lg border border-gray-200 p-2.5 text-sm dark:border-gray-800"
              >
                <input
                  type="checkbox"
                  class="mt-0.5 size-4 accent-primary-600"
                  :checked="hasModule(activeScope.kind, role.key, module.key)"
                  @change="toggleModule(activeScope.kind, role.key, module.key)"
                />
                <span class="min-w-0">
                  <span class="flex items-center gap-1.5 font-medium">
                    <UIcon :name="module.icon" class="size-4 shrink-0 text-primary-600" />
                    {{ module.label }}
                  </span>
                  <span class="mt-0.5 block text-xs text-gray-500">
                    {{ module.description }}
                  </span>
                </span>
              </label>
            </div>
          </UCard>
        </div>

        <div class="mt-4 flex flex-wrap items-center gap-3">
          <UButton
            icon="i-lucide-save"
            :label="`Save ${activeScope.label.toLowerCase()}`"
            :loading="saving"
            @click="saveScope()"
          />
          <UButton
            v-if="activeScope.kind === 'department' || activeScope.kind === 'group'"
            color="neutral"
            variant="outline"
            icon="i-lucide-sparkles"
            label="Apply Leader & Assistant starter set"
            @click="applyStarterSet()"
          />
          <span v-if="message" class="text-sm text-green-700">{{ message }}</span>
          <span v-if="saveError" class="text-sm text-red-600">{{ saveError }}</span>
        </div>
      </template>
    </template>
  </div>
</template>
