<script setup lang="ts">
/**
 * Church role profiles admin (batch 63): first approved template set with
 * holders and custom-role profile assignment. Structural/positional templates
 * link to their owning registers; custom-role templates create and assign a
 * dedicated scoped role.
 */
import { ROLE_PROFILE_KIND_LABELS, type RoleProfileTemplate } from '@afc/shared'

const props = defineProps<{ canManage: boolean }>()

const api = useApi()

interface RoleProfileHolder {
  user_id?: string
  person_id?: string
  name: string
  email?: string | null
  scope_label: string
  detail?: string | null
  href?: string
}
interface RoleProfileRow extends RoleProfileTemplate {
  role_ready: boolean
  holders: RoleProfileHolder[]
}
interface Payload {
  data: { templates: RoleProfileRow[] }
}
interface SearchUser {
  id: string
  email: string
  first_name: string | null
  last_name: string | null
  staff_role: string | null
  staff_roles?: string[] | null
  status: string
  branch: string | null
  zone: string | null
  area: string | null
}
interface BranchOptionRow {
  id: string
  name: string
  zone?: string | null
  area?: string | null
}

const { data, pending, error, refresh } = await useAsyncData('admin-role-profiles', () =>
  api.get<Payload>('/api/admin/role-profiles'),
)
const templates = computed<RoleProfileRow[]>(() => data.value?.data?.templates ?? [])

const selectedTemplateKey = ref('')
watch(
  templates,
  (rows: RoleProfileRow[]) => {
    if (
      !selectedTemplateKey.value ||
      !rows.some((row) => row.key === selectedTemplateKey.value)
    ) {
      selectedTemplateKey.value = rows[0]?.key ?? ''
    }
  },
  { immediate: true },
)
const selectedTemplate = computed<RoleProfileRow | null>(
  () =>
    templates.value.find(
      (row: RoleProfileRow) => row.key === selectedTemplateKey.value,
    ) ?? null,
)
const isCustomRole = computed(() => selectedTemplate.value?.kind === 'custom_role')

const templateOptions = computed(() =>
  templates.value.map((template: RoleProfileRow) => ({
    label: `${template.label} · ${ROLE_PROFILE_KIND_LABELS[template.kind]}`,
    value: template.key,
  })),
)

const userSearch = ref('')
const users = ref<SearchUser[]>([])
const usersPending = ref(false)
const assignUserId = ref('')
const branches = ref<BranchOptionRow[]>([])
const zones = ref<Array<{ id: string; name: string }>>([])
const areas = ref<Array<{ id: string; name: string }>>([])
const assignScope = ref({ branch: '', zone: '', area: '' })
const assigning = ref(false)
const assignMessage = ref('')
const assignError = ref('')
const removingKey = ref('')
const removeMessage = ref('')
const removeError = ref('')

const userOptions = computed(() =>
  users.value.map((user: SearchUser) => {
    const full = `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim()
    return {
      label: `${full || user.email} — ${user.email}${user.staff_role ? ` · ${user.staff_role}` : ''}`,
      value: user.id,
    }
  }),
)
const branchOptions = computed(() => [
  { label: 'Keep / choose branch…', value: '' },
  ...branches.value.map((row: BranchOptionRow) => ({ label: row.name, value: row.id })),
])
const zoneOptions = computed(() => [
  { label: 'Keep / choose zone…', value: '' },
  ...zones.value.map((row: { id: string; name: string }) => ({
    label: row.name,
    value: row.id,
  })),
])
const areaOptions = computed(() => [
  { label: 'Keep / choose area…', value: '' },
  ...areas.value.map((row: { id: string; name: string }) => ({
    label: row.name,
    value: row.id,
  })),
])

async function searchUsers(): Promise<void> {
  usersPending.value = true
  try {
    const res = await api.get<{ data: SearchUser[] }>('/api/admin/users', {
      query: userSearch.value.trim() ? { search: userSearch.value.trim() } : {},
    })
    users.value = res.data ?? []
  } catch {
    users.value = []
  } finally {
    usersPending.value = false
  }
}

watch(assignUserId, (id: string) => {
  const user = users.value.find((row: SearchUser) => row.id === id)
  if (!user) return
  assignScope.value = {
    branch: user.branch ?? '',
    zone: user.zone ?? '',
    area: user.area ?? '',
  }
})

watch(
  () => assignScope.value.branch,
  (branchId: string) => {
    if (!branchId) return
    const row = branches.value.find((entry: BranchOptionRow) => entry.id === branchId)
    if (row?.zone) assignScope.value.zone = String(row.zone)
    if (row?.area) assignScope.value.area = String(row.area)
  },
)

async function assignProfile(): Promise<void> {
  assignMessage.value = ''
  assignError.value = ''
  const template = selectedTemplate.value
  if (!template) {
    assignError.value = 'Choose a role profile'
    return
  }
  if (template.kind !== 'custom_role') {
    assignError.value = `Assign ${template.label} from ${template.assign_label}`
    return
  }
  if (!assignUserId.value) {
    assignError.value = 'Choose an account to receive this role profile'
    return
  }
  assigning.value = true
  try {
    await api.post('/api/admin/role-profiles/assign', {
      template: template.key,
      user_id: assignUserId.value,
      ...(assignScope.value.branch ? { branch: assignScope.value.branch } : {}),
      ...(assignScope.value.zone ? { zone: assignScope.value.zone } : {}),
      ...(assignScope.value.area ? { area: assignScope.value.area } : {}),
    })
    assignMessage.value = `${template.label} assigned.`
    await Promise.all([refresh(), searchUsers()])
  } catch (cause) {
    assignError.value =
      (cause as { message?: string }).message ?? 'Could not assign the role profile'
  } finally {
    assigning.value = false
  }
}

async function unassignHolder(
  template: RoleProfileRow,
  holder: RoleProfileHolder,
): Promise<void> {
  if (!holder.user_id) return
  removeMessage.value = ''
  removeError.value = ''
  removingKey.value = `${template.key}:${holder.user_id}`
  try {
    await api.post('/api/admin/role-profiles/unassign', {
      template: template.key,
      user_id: holder.user_id,
    })
    removeMessage.value = `${template.label} removed from ${holder.email ?? holder.name}.`
    await Promise.all([refresh(), searchUsers()])
  } catch (cause) {
    removeError.value =
      (cause as { message?: string }).message ?? 'Could not remove the role profile'
  } finally {
    removingKey.value = ''
  }
}

onMounted(async () => {
  const [branchRes, zoneRes, areaRes] = await Promise.all([
    api.get<BranchOptionRow[]>('/api/branches').catch(() => [] as BranchOptionRow[]),
    api
      .get<Array<{ id: string; name: string }>>('/api/zones')
      .catch(() => [] as Array<{ id: string; name: string }>),
    api
      .get<Array<{ id: string; name: string }>>('/api/areas')
      .catch(() => [] as Array<{ id: string; name: string }>),
  ])
  branches.value = Array.isArray(branchRes) ? branchRes : []
  zones.value = Array.isArray(zoneRes) ? zoneRes : []
  areas.value = Array.isArray(areaRes) ? areaRes : []
  await searchUsers()
})
</script>

<template>
  <div class="space-y-4">
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load role profiles"
      :description="error.message"
    />
    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <template v-else>
      <UCard>
        <template #header>
          <div>
            <h2 class="text-base font-semibold">Assign a church role profile</h2>
            <p class="mt-1 text-xs text-gray-500">
              Custom-role profiles create/ensure a dedicated Directus role with scoped
              collections and assign it to an existing account. Structural and positional
              profiles are assigned on their owning registers so they stay live and
              single-sourced.
            </p>
          </div>
        </template>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Role profile" required>
            <USelect
              v-model="selectedTemplateKey"
              :items="templateOptions"
              class="w-full"
            />
          </UFormField>
          <div v-if="selectedTemplate" class="flex items-end">
            <p class="text-xs text-gray-500">
              <UBadge color="neutral" variant="subtle" size="xs" class="mr-1">
                {{ ROLE_PROFILE_KIND_LABELS[selectedTemplate.kind] }}
              </UBadge>
              Default scope: {{ selectedTemplate.default_scope }}
            </p>
          </div>
        </div>

        <div v-if="selectedTemplate && !isCustomRole" class="mt-3">
          <UAlert
            color="info"
            variant="subtle"
            :title="`${selectedTemplate.label} is assigned in its owning register`"
            :description="selectedTemplate.description"
          >
            <template #actions>
              <UButton
                :to="selectedTemplate.assign_href"
                size="xs"
                :label="selectedTemplate.assign_label"
              />
            </template>
          </UAlert>
        </div>

        <div v-else-if="selectedTemplate && isCustomRole" class="mt-3 space-y-3">
          <p class="text-xs text-gray-500">{{ selectedTemplate.description }}</p>
          <div class="flex flex-wrap items-end gap-2">
            <UInput
              v-model="userSearch"
              placeholder="Search account by name or email…"
              icon="i-lucide-search"
              class="min-w-60 flex-1"
              @keyup.enter="searchUsers()"
            />
            <UButton
              label="Search"
              icon="i-lucide-search"
              color="neutral"
              variant="outline"
              :loading="usersPending"
              @click="searchUsers()"
            />
          </div>
          <UFormField label="Account" required>
            <USelect
              v-model="assignUserId"
              :items="userOptions"
              placeholder="Choose an account"
              class="w-full"
            />
          </UFormField>
          <div class="grid gap-2 sm:grid-cols-3">
            <UFormField label="Branch coverage">
              <EntitySelect
                v-model="assignScope.branch"
                :items="branchOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Zone coverage">
              <EntitySelect
                v-model="assignScope.zone"
                :items="zoneOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Area coverage">
              <EntitySelect
                v-model="assignScope.area"
                :items="areaOptions"
                class="w-full"
              />
            </UFormField>
          </div>
          <p class="text-xs text-gray-500">
            At least a branch or zone is required. A branch selection fills its zone/area
            automatically. Existing coverage is prefilled when you pick an account.
          </p>
          <p v-if="assignError" class="text-xs text-red-600">{{ assignError }}</p>
          <p v-if="assignMessage" class="text-xs text-green-700 dark:text-green-300">
            {{ assignMessage }}
          </p>
          <UButton
            v-if="props.canManage"
            icon="i-lucide-user-check"
            :label="`Ensure role & assign ${selectedTemplate.label}`"
            :loading="assigning"
            @click="assignProfile()"
          />
          <p v-else class="text-xs text-gray-500">
            Only area and super admins can assign role profiles.
          </p>
        </div>
      </UCard>

      <p v-if="removeError" class="text-xs text-red-600">{{ removeError }}</p>
      <p v-if="removeMessage" class="text-xs text-green-700 dark:text-green-300">
        {{ removeMessage }}
      </p>

      <div class="grid gap-3 xl:grid-cols-2">
        <UCard v-for="template in templates" :key="template.key">
          <template #header>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 class="text-base font-semibold">{{ template.label }}</h3>
                <p class="mt-0.5 text-xs text-gray-500">
                  {{ template.description }}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-1">
                <UBadge color="primary" variant="subtle" size="xs">
                  {{ ROLE_PROFILE_KIND_LABELS[template.kind] }}
                </UBadge>
                <UBadge color="neutral" variant="subtle" size="xs">
                  {{ template.default_scope }}
                </UBadge>
                <UBadge
                  v-if="template.kind === 'custom_role' && !template.role_ready"
                  color="warning"
                  variant="subtle"
                  size="xs"
                >
                  role not created yet
                </UBadge>
              </div>
            </div>
          </template>
          <div class="flex flex-wrap gap-1.5">
            <UBadge
              v-for="moduleLabel in template.modules"
              :key="moduleLabel"
              color="neutral"
              variant="subtle"
              size="xs"
            >
              {{ moduleLabel }}
            </UBadge>
          </div>
          <div class="mt-3">
            <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Holders ({{ template.holders.length }})
            </p>
            <p v-if="template.holders.length === 0" class="mt-1 text-xs text-gray-400">
              No holders assigned yet.
            </p>
            <ul
              v-else
              class="mt-1.5 divide-y divide-gray-100 text-sm dark:divide-gray-800"
            >
              <li
                v-for="holder in template.holders"
                :key="`${holder.user_id ?? holder.person_id ?? holder.name}-${holder.scope_label}`"
                class="flex flex-wrap items-center gap-2 py-1.5"
              >
                <span class="min-w-0 flex-1">
                  <span class="font-medium">{{ holder.name }}</span>
                  <span v-if="holder.email" class="ml-1 font-mono text-xs text-gray-500">
                    {{ holder.email }}
                  </span>
                  <span class="block text-xs text-gray-500">
                    {{ holder.scope_label }}
                    <span v-if="holder.detail"> · {{ holder.detail }}</span>
                  </span>
                </span>
                <UButton
                  v-if="holder.href"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-arrow-up-right"
                  label="Open"
                  :to="holder.href"
                />
                <UButton
                  v-if="
                    props.canManage && template.kind === 'custom_role' && holder.user_id
                  "
                  size="xs"
                  color="error"
                  variant="ghost"
                  label="Remove"
                  :loading="removingKey === `${template.key}:${holder.user_id}`"
                  @click="unassignHolder(template, holder)"
                />
              </li>
            </ul>
          </div>
          <div
            v-if="template.kind !== 'custom_role'"
            class="mt-3 flex justify-end border-t border-gray-100 pt-3 dark:border-gray-800"
          >
            <UButton
              :to="template.assign_href"
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-arrow-up-right"
              :label="template.assign_label"
            />
          </div>
        </UCard>
      </div>
    </template>
  </div>
</template>
