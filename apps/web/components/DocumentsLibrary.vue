<script setup lang="ts">
import {
  DRIVE_ACCESS_MODES,
  DRIVE_AUDIENCES,
  driveAudienceLabel,
  driveModuleLabel,
  type DriveAccessMode,
  type DriveLibraryModule,
} from '@afc/shared'

/**
 * Module-scoped Google Drive document library (Dec 2026).
 * Each portal section passes its fixed module — Youth documents only show
 * Youth folders, Church Office only Church Office folders, Events only event
 * folders. Folders are configured Private (area admins only) or Role based
 * (selected audiences). Link-public folders work with no server credentials;
 * private Drive folders use Google service-account/OAuth env configuration.
 */
const props = defineProps<{ module: DriveLibraryModule }>()

const api = useApi()
const sectionLabel = computed(() => driveModuleLabel(props.module))
const libraryTitle = computed(() => {
  if (props.module === 'church_office') return 'Church Office documents'
  if (props.module === 'youth') return 'Youth documents'
  if (props.module === 'events') return 'Event Drive — planning files'
  return `${sectionLabel.value} documents`
})
const libraryDescription = computed(() =>
  props.module === 'events'
    ? 'Google Drive folders for event planning files and internal team collaboration — separate from participant Resources.'
    : `Google Drive folders and documents linked for ${sectionLabel.value} — files stay in Google Drive and open or download through the portal.`,
)

interface DriveLink {
  id: string
  label: string
  module: string
  folder_id: string
  description: string | null
  sort_order: number
  active: boolean
  access_mode: 'private' | 'role_based'
  allowed_audiences: string[]
  can_access: boolean
}
interface DriveEntry {
  id: string
  name: string
  kind: string
  is_folder: boolean
  mime_type: string | null
  modified: string | null
  size: number | null
  google_url: string | null
  view_url: string | null
  download_url: string | null
  browse_token?: string
}
interface DriveMeta {
  can_configure: boolean
  google: {
    drive: { configured: boolean; mode: string }
    photos: { configured: boolean; missing: string[] }
  }
  audiences?: Array<{ key: string; label: string; hint: string }>
}

const { data, pending, error, refresh } = await useAsyncData(
  `drive-library-links-${props.module}`,
  () =>
    api.get<{ data: DriveLink[]; meta: DriveMeta }>('/api/drive/links', {
      query: { all: '1' },
    }),
)
const links = computed<DriveLink[]>(() => data.value?.data ?? [])
const meta = computed<DriveMeta | null>(() => data.value?.meta ?? null)
const canConfigure = computed(() => meta.value?.can_configure === true)

const moduleLinks = computed(() =>
  links.value
    .filter((link: DriveLink) => link.module === props.module)
    .sort(
      (a: DriveLink, b: DriveLink) =>
        a.sort_order - b.sort_order || a.label.localeCompare(b.label),
    ),
)
const visibleLinks = computed(() =>
  moduleLinks.value.filter(
    (link: DriveLink) => canConfigure.value || (link.active && link.can_access),
  ),
)

function audiencesLabel(link: DriveLink): string {
  if (
    !link.allowed_audiences ||
    link.allowed_audiences.length === 0 ||
    link.allowed_audiences.includes('all_staff')
  ) {
    return 'All staff'
  }
  return link.allowed_audiences.map(driveAudienceLabel).join(', ')
}
function linkAccessSummary(link: DriveLink): string {
  if (link.access_mode === 'private') return 'Private — admins only'
  return audiencesLabel(link)
}

const selectedLink = ref<DriveLink | null>(null)
const folderStack = ref<Array<{ id: string; name: string; access?: string }>>([])
const browseEntries = ref<DriveEntry[]>([])
const browseSource = ref('')
const browseLoading = ref(false)
const browseError = ref('')
const entrySearch = ref('')
type DriveViewMode = 'list' | 'box' | 'details'
const viewMode = ref<DriveViewMode>('list')
const viewModeOptions = [
  { key: 'list', label: 'List', icon: 'i-lucide-list' },
  { key: 'box', label: 'Box', icon: 'i-lucide-layout-grid' },
  { key: 'details', label: 'Details', icon: 'i-lucide-table-2' },
] as const

const filteredEntries = computed(() => {
  const needle = entrySearch.value.trim().toLowerCase()
  const rows = [...browseEntries.value].sort(
    (a, b) => Number(b.is_folder) - Number(a.is_folder) || a.name.localeCompare(b.name),
  )
  if (!needle) return rows
  return rows.filter((entry) => entry.name.toLowerCase().includes(needle))
})

async function loadFolder(folderId: string, access?: string): Promise<void> {
  browseLoading.value = true
  browseError.value = ''
  try {
    const res = await api.get<{
      data: { folder_id: string; entries: DriveEntry[]; source: string }
    }>('/api/drive/browse', {
      query: { folder_id: folderId, ...(access ? { access } : {}) },
    })
    browseEntries.value = res.data.entries ?? []
    browseSource.value = res.data.source
    entrySearch.value = ''
  } catch (cause) {
    browseEntries.value = []
    browseError.value =
      (cause as { message?: string }).message ?? 'Could not load this Drive folder.'
  } finally {
    browseLoading.value = false
  }
}
function openLink(link: DriveLink): void {
  selectedLink.value = link
  folderStack.value = [{ id: link.folder_id, name: link.label }]
  void loadFolder(link.folder_id)
}
function openFolder(entry: DriveEntry): void {
  if (!entry.is_folder) return
  folderStack.value = [
    ...folderStack.value,
    { id: entry.id, name: entry.name, access: entry.browse_token },
  ]
  void loadFolder(entry.id, entry.browse_token)
}
function openBreadcrumb(index: number): void {
  folderStack.value = folderStack.value.slice(0, index + 1)
  const current = folderStack.value[folderStack.value.length - 1]
  if (current) void loadFolder(current.id, current.access)
}
function goUp(): void {
  if (folderStack.value.length <= 1) return
  folderStack.value = folderStack.value.slice(0, -1)
  const current = folderStack.value[folderStack.value.length - 1]
  if (current) void loadFolder(current.id, current.access)
}

const KIND_ICONS: Record<string, string> = {
  folder: 'i-lucide-folder',
  document: 'i-lucide-file-text',
  spreadsheet: 'i-lucide-table-2',
  presentation: 'i-lucide-presentation',
  pdf: 'i-lucide-file-text',
  image: 'i-lucide-image',
  video: 'i-lucide-video',
  audio: 'i-lucide-music',
  archive: 'i-lucide-file-archive',
  other: 'i-lucide-file',
}
const KIND_LABELS: Record<string, string> = {
  folder: 'Folder',
  document: 'Google Doc',
  spreadsheet: 'Google Sheet',
  presentation: 'Google Slides',
  pdf: 'PDF',
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  archive: 'Archive',
  other: 'File',
}
function kindIcon(entry: DriveEntry): string {
  return KIND_ICONS[entry.kind] ?? 'i-lucide-file'
}
function kindLabel(entry: DriveEntry): string {
  return KIND_LABELS[entry.kind] ?? 'File'
}
function formatSize(bytes: number | null): string {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const showForm = ref(false)
const editing = ref<DriveLink | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  label: '',
  module: props.module as DriveLibraryModule,
  folder: '',
  description: '',
  sort_order: 0,
  active: true,
  access_mode: 'private' as DriveAccessMode,
  allowed_audiences: ['all_staff'] as string[],
})
const accessModeChoices = DRIVE_ACCESS_MODES.map((mode) => ({
  label: mode.label,
  value: mode.key,
}))
const accessModeHint = computed(
  () => DRIVE_ACCESS_MODES.find((mode) => mode.key === form.access_mode)?.hint ?? '',
)
const audienceChoices = DRIVE_AUDIENCES.map((audience) => ({
  label: audience.label,
  value: audience.key,
  hint: audience.hint,
}))
function setAllStaff(): void {
  form.allowed_audiences = ['all_staff']
}
function toggleAudience(key: string): void {
  if (key === 'all_staff') {
    setAllStaff()
    return
  }
  const next = form.allowed_audiences.filter((value: string) => value !== 'all_staff')
  form.allowed_audiences = next.includes(key)
    ? next.filter((value: string) => value !== key)
    : [...next, key]
  if (form.allowed_audiences.length === 0) form.allowed_audiences = ['all_staff']
}
function openCreate(): void {
  editing.value = null
  formError.value = ''
  Object.assign(form, {
    label: '',
    module: props.module,
    folder: '',
    description: '',
    sort_order: 0,
    active: true,
    access_mode: 'private' as DriveAccessMode,
    allowed_audiences: ['all_staff'],
  })
  showForm.value = true
}
function openEdit(link: DriveLink): void {
  editing.value = link
  formError.value = ''
  Object.assign(form, {
    label: link.label,
    module: props.module,
    folder: link.folder_id,
    description: link.description ?? '',
    sort_order: link.sort_order ?? 0,
    active: link.active,
    access_mode: (link.access_mode ?? 'role_based') as DriveAccessMode,
    allowed_audiences:
      link.allowed_audiences && link.allowed_audiences.length > 0
        ? [...link.allowed_audiences]
        : ['all_staff'],
  })
  showForm.value = true
}
async function saveLink(): Promise<void> {
  formError.value = ''
  if (!form.label.trim() || !form.folder.trim()) {
    formError.value = 'Enter a folder label and a Google Drive folder link or ID.'
    return
  }
  saving.value = true
  try {
    const res = await api.post<{ data: DriveLink }>('/api/drive/links', {
      ...(editing.value ? { id: editing.value.id } : {}),
      label: form.label.trim(),
      module: props.module,
      folder: form.folder.trim(),
      description: form.description.trim() || null,
      sort_order: Number(form.sort_order) || 0,
      active: form.active,
      access_mode: form.access_mode,
      allowed_audiences:
        form.allowed_audiences.length > 0 ? form.allowed_audiences : ['all_staff'],
    })
    showForm.value = false
    await refresh()
    if (!editing.value || selectedLink.value?.id === editing.value.id) {
      const saved =
        links.value.find((link: DriveLink) => link.id === res.data.id) ?? res.data
      openLink(saved)
    }
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the folder link.'
  } finally {
    saving.value = false
  }
}
async function deleteLink(link: DriveLink): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Remove the Drive link "${link.label}"?`)
  ) {
    return
  }
  try {
    await api.remove(`/api/drive/links/${link.id}`)
    if (selectedLink.value?.id === link.id) {
      selectedLink.value = null
      folderStack.value = []
      browseEntries.value = []
    }
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not remove the link.'
  }
}

onMounted(() => {
  if (!selectedLink.value && visibleLinks.value.length > 0) {
    openLink(visibleLinks.value[0]!)
  }
})
watch(visibleLinks, (rows: DriveLink[]) => {
  if (selectedLink.value && !rows.some((link) => link.id === selectedLink.value?.id)) {
    selectedLink.value = null
    folderStack.value = []
    browseEntries.value = []
  }
  if (!selectedLink.value && rows.length > 0) openLink(rows[0]!)
})
</script>

<template>
  <div>
    <PageHeader :title="libraryTitle" :description="libraryDescription">
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          :loading="pending"
          @click="refresh()"
        />
        <UButton
          v-if="canConfigure"
          icon="i-lucide-plus"
          label="Add Drive folder"
          @click="openCreate"
        />
      </template>
    </PageHeader>
    <slot name="tabs" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load document links"
      :description="error.message"
    />
    <UAlert
      v-else-if="meta && meta.google.drive.mode === 'public_only'"
      class="mb-4"
      color="info"
      variant="subtle"
      title="Public link-shared Drive folders work now"
      description="To connect private folders, configure GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON (share the folders with the service account) or GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET / GOOGLE_OAUTH_REFRESH_TOKEN on the server."
    />
    <UAlert
      v-else-if="meta && meta.google.drive.configured"
      class="mb-4"
      color="success"
      variant="subtle"
      :title="`Google Drive API connected (${meta.google.drive.mode.replace('_', ' ')})`"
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
      <EmptyState
        v-if="visibleLinks.length === 0"
        title="No Drive folders linked yet"
        :description="`An area administrator can add a Google Drive folder link for ${sectionLabel}.`"
      />
      <div v-else class="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div class="space-y-2">
          <button
            v-for="link in visibleLinks"
            :key="link.id"
            type="button"
            class="w-full rounded-xl border p-3 text-left transition"
            :class="
              selectedLink?.id === link.id
                ? 'border-primary-500 bg-primary-50 ring-1 ring-primary-500 dark:bg-primary-950/30'
                : 'border-gray-200 bg-white hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900 dark:hover:border-gray-700'
            "
            @click="openLink(link)"
          >
            <div class="flex items-start gap-2">
              <UIcon
                name="i-lucide-folder-open"
                class="mt-0.5 size-4 shrink-0 text-amber-500"
              />
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-semibold">{{ link.label }}</p>
                <p class="mt-0.5 text-xs text-gray-500">
                  {{ linkAccessSummary(link) }}
                  <span v-if="!link.active"> · inactive</span>
                  <span v-if="!link.can_access" class="text-amber-600">
                    · not in your audiences
                  </span>
                </p>
                <p
                  v-if="link.description"
                  class="mt-1 line-clamp-2 text-xs text-gray-500"
                >
                  {{ link.description }}
                </p>
              </div>
            </div>
          </button>
        </div>

        <UCard v-if="selectedLink">
          <template #header>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h2 class="text-base font-semibold">{{ selectedLink.label }}</h2>
                  <UBadge color="neutral" variant="subtle" size="xs">
                    {{ driveModuleLabel(selectedLink.module) }}
                  </UBadge>
                  <UBadge
                    v-if="browseSource === 'public_folder'"
                    color="info"
                    variant="subtle"
                    size="xs"
                  >
                    Public Drive folder
                  </UBadge>
                  <UBadge
                    v-else-if="browseSource === 'drive_api'"
                    color="success"
                    variant="subtle"
                    size="xs"
                  >
                    Google Drive API
                  </UBadge>
                </div>
                <nav class="mt-2 flex flex-wrap items-center gap-1 text-xs text-gray-500">
                  <button
                    v-for="(crumb, index) in folderStack"
                    :key="`${crumb.id}-${index}`"
                    type="button"
                    class="hover:text-primary-600 hover:underline"
                    @click="openBreadcrumb(index)"
                  >
                    {{ crumb.name
                    }}<span v-if="index < folderStack.length - 1" class="mx-1">/</span>
                  </button>
                </nav>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <UButton
                  v-if="folderStack.length > 1"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-arrow-left"
                  label="Up"
                  @click="goUp"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-external-link"
                  label="Open in Google Drive"
                  :to="`https://drive.google.com/drive/folders/${selectedLink.folder_id}`"
                  target="_blank"
                />
              </div>
            </div>
          </template>

          <div class="mb-3 flex flex-wrap items-center gap-2">
            <UInput
              v-model="entrySearch"
              icon="i-lucide-search"
              placeholder="Search this folder…"
              class="w-full sm:max-w-xs"
            />
            <span v-if="!browseLoading" class="text-xs text-gray-500">
              {{ filteredEntries.length }} item{{
                filteredEntries.length === 1 ? '' : 's'
              }}
            </span>
            <div
              class="ml-auto flex items-center gap-0.5 rounded-lg border border-gray-200 p-0.5 dark:border-gray-800"
              role="group"
              aria-label="File view"
            >
              <UButton
                v-for="mode in viewModeOptions"
                :key="mode.key"
                size="xs"
                :icon="mode.icon"
                :label="mode.label"
                :variant="viewMode === mode.key ? 'soft' : 'ghost'"
                :color="viewMode === mode.key ? 'primary' : 'neutral'"
                :aria-pressed="viewMode === mode.key"
                @click="viewMode = mode.key"
              />
            </div>
          </div>

          <UAlert
            v-if="browseError"
            color="error"
            variant="subtle"
            title="Could not open this Drive folder"
            :description="browseError"
          />
          <div v-else-if="browseLoading" class="flex justify-center py-8">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-6 animate-spin text-gray-400"
            />
          </div>
          <EmptyState
            v-else-if="filteredEntries.length === 0"
            title="This folder is empty"
            :description="
              entrySearch
                ? 'No files or folders match your search.'
                : 'Add documents in Google Drive and refresh.'
            "
          />
          <ul
            v-else-if="viewMode === 'list'"
            class="divide-y divide-gray-100 dark:divide-gray-800"
          >
            <li
              v-for="entry in filteredEntries"
              :key="entry.id"
              class="flex flex-wrap items-center gap-3 py-2.5"
            >
              <button
                v-if="entry.is_folder"
                type="button"
                class="flex min-w-0 flex-1 items-center gap-2 text-left"
                @click="openFolder(entry)"
              >
                <UIcon :name="kindIcon(entry)" class="size-5 shrink-0 text-amber-500" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm font-medium hover:underline">
                    {{ entry.name }}
                  </span>
                  <span class="text-xs text-gray-500">
                    {{ kindLabel(entry) }}
                    <template v-if="entry.modified"> · {{ entry.modified }}</template>
                  </span>
                </span>
              </button>
              <div v-else class="flex min-w-0 flex-1 items-center gap-2">
                <UIcon :name="kindIcon(entry)" class="size-5 shrink-0 text-primary-600" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm font-medium">{{ entry.name }}</span>
                  <span class="text-xs text-gray-500">
                    {{ kindLabel(entry) }}
                    <template v-if="entry.modified"> · {{ entry.modified }}</template>
                    <template v-if="entry.size"> · {{ formatSize(entry.size) }}</template>
                  </span>
                </span>
              </div>
              <div v-if="!entry.is_folder" class="flex flex-wrap items-center gap-1">
                <UButton
                  v-if="entry.view_url"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-eye"
                  label="View"
                  :to="entry.view_url"
                  target="_blank"
                />
                <UButton
                  v-if="entry.download_url"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-download"
                  label="Download"
                  :to="entry.download_url"
                  target="_blank"
                />
                <UButton
                  v-if="entry.google_url"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-external-link"
                  aria-label="Open in Google Drive"
                  :to="entry.google_url"
                  target="_blank"
                />
              </div>
            </li>
          </ul>
          <div
            v-else-if="viewMode === 'box'"
            class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          >
            <div
              v-for="entry in filteredEntries"
              :key="entry.id"
              class="flex min-w-0 flex-col rounded-xl border border-gray-200 p-3 dark:border-gray-800"
            >
              <div class="flex min-w-0 items-start gap-2">
                <UIcon
                  :name="kindIcon(entry)"
                  class="size-7 shrink-0"
                  :class="entry.is_folder ? 'text-amber-500' : 'text-primary-600'"
                />
                <div class="min-w-0 flex-1">
                  <button
                    v-if="entry.is_folder"
                    type="button"
                    class="block w-full truncate text-left text-sm font-medium hover:underline"
                    :title="entry.name"
                    @click="openFolder(entry)"
                  >
                    {{ entry.name }}
                  </button>
                  <p v-else class="truncate text-sm font-medium" :title="entry.name">
                    {{ entry.name }}
                  </p>
                  <p class="mt-0.5 text-xs text-gray-500">
                    {{ kindLabel(entry) }}
                    <template v-if="entry.modified"> · {{ entry.modified }}</template>
                    <template v-if="entry.size"> · {{ formatSize(entry.size) }}</template>
                  </p>
                </div>
              </div>
              <div
                class="mt-3 flex flex-wrap items-center gap-1 border-t border-gray-100 pt-2 dark:border-gray-800"
              >
                <template v-if="entry.is_folder">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-folder-open"
                    label="Open"
                    @click="openFolder(entry)"
                  />
                </template>
                <template v-else>
                  <UButton
                    v-if="entry.view_url"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-eye"
                    label="View"
                    :to="entry.view_url"
                    target="_blank"
                  />
                  <UButton
                    v-if="entry.download_url"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-download"
                    label="Download"
                    :to="entry.download_url"
                    target="_blank"
                  />
                  <UButton
                    v-if="entry.google_url"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-external-link"
                    aria-label="Open in Google Drive"
                    :to="entry.google_url"
                    target="_blank"
                  />
                </template>
              </div>
            </div>
          </div>
          <div v-else class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr class="text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-3 py-2 font-medium">Name</th>
                  <th class="px-3 py-2 font-medium">Type</th>
                  <th class="px-3 py-2 font-medium">Modified</th>
                  <th class="px-3 py-2 font-medium">Size</th>
                  <th class="px-3 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="entry in filteredEntries" :key="entry.id">
                  <td class="px-3 py-2">
                    <button
                      v-if="entry.is_folder"
                      type="button"
                      class="flex items-center gap-2 text-left font-medium hover:underline"
                      @click="openFolder(entry)"
                    >
                      <UIcon
                        :name="kindIcon(entry)"
                        class="size-4 shrink-0 text-amber-500"
                      />
                      <span class="truncate">{{ entry.name }}</span>
                    </button>
                    <div v-else class="flex items-center gap-2">
                      <UIcon
                        :name="kindIcon(entry)"
                        class="size-4 shrink-0 text-primary-600"
                      />
                      <span class="truncate font-medium">{{ entry.name }}</span>
                    </div>
                  </td>
                  <td class="px-3 py-2 text-xs text-gray-500">
                    {{ kindLabel(entry) }}
                  </td>
                  <td class="px-3 py-2 text-xs text-gray-500">
                    {{ entry.modified || '—' }}
                  </td>
                  <td class="px-3 py-2 text-xs text-gray-500">
                    {{ entry.size ? formatSize(entry.size) : '—' }}
                  </td>
                  <td class="px-3 py-2">
                    <div class="flex flex-wrap justify-end gap-1">
                      <UButton
                        v-if="entry.is_folder"
                        size="xs"
                        color="neutral"
                        variant="outline"
                        icon="i-lucide-folder-open"
                        label="Open"
                        @click="openFolder(entry)"
                      />
                      <template v-else>
                        <UButton
                          v-if="entry.view_url"
                          size="xs"
                          color="neutral"
                          variant="outline"
                          icon="i-lucide-eye"
                          label="View"
                          :to="entry.view_url"
                          target="_blank"
                        />
                        <UButton
                          v-if="entry.download_url"
                          size="xs"
                          color="neutral"
                          variant="outline"
                          icon="i-lucide-download"
                          label="Download"
                          :to="entry.download_url"
                          target="_blank"
                        />
                        <UButton
                          v-if="entry.google_url"
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          icon="i-lucide-external-link"
                          aria-label="Open in Google Drive"
                          :to="entry.google_url"
                          target="_blank"
                        />
                      </template>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </div>

      <UCard v-if="canConfigure" class="mt-6">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold">Configured Drive folders</h2>
              <p class="text-xs text-gray-500">
                Area administrators can link folders for {{ sectionLabel }}. Documents
                stay in Google Drive.
              </p>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-plus"
              label="Add folder"
              @click="openCreate"
            />
          </div>
        </template>
        <p v-if="moduleLinks.length === 0" class="text-sm text-gray-500">
          No folders linked yet.
        </p>
        <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
          <li
            v-for="link in moduleLinks"
            :key="`config-${link.id}`"
            class="flex flex-wrap items-center gap-2 py-2 text-sm"
          >
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium">{{ link.label }}</p>
              <p class="truncate text-xs text-gray-500">
                {{ driveModuleLabel(link.module) }} · folder
                <span class="font-mono">{{ link.folder_id }}</span>
              </p>
              <p class="truncate text-xs text-gray-500">
                Access: {{ linkAccessSummary(link) }}
              </p>
            </div>
            <UBadge
              :color="link.active ? 'success' : 'neutral'"
              variant="subtle"
              size="xs"
            >
              {{ link.active ? 'active' : 'inactive' }}
            </UBadge>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-pencil"
              label="Edit"
              @click="openEdit(link)"
            />
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              icon="i-lucide-trash-2"
              label="Remove"
              @click="deleteLink(link)"
            />
          </li>
        </ul>
      </UCard>
    </template>

    <UModal
      v-model:open="showForm"
      :title="editing ? 'Edit Drive folder link' : 'Add Drive folder link'"
      :dismissible="false"
    >
      <template #body>
        <div class="space-y-3">
          <UAlert
            v-if="formError"
            color="error"
            variant="subtle"
            :description="formError"
          />
          <UFormField label="Label" required>
            <UInput
              v-model="form.label"
              placeholder="e.g. Church Office documents"
              class="w-full"
            />
          </UFormField>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Section">
              <p
                class="rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
              >
                {{ sectionLabel }}
              </p>
            </UFormField>
            <UFormField label="Sort order">
              <UInput
                v-model.number="form.sort_order"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
          </div>
          <UFormField
            label="Google Drive folder link or ID"
            required
            hint="Paste https://drive.google.com/drive/folders/... or the folder ID"
          >
            <UInput
              v-model="form.folder"
              placeholder="https://drive.google.com/drive/folders/…"
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Access"
            hint="Private folders are visible only to area administrators who manage Documents. Role based folders are visible to the selected audiences."
          >
            <USelect
              v-model="form.access_mode"
              :items="accessModeChoices"
              class="w-full"
            />
          </UFormField>
          <UAlert
            v-if="form.access_mode === 'private'"
            color="info"
            variant="subtle"
            :description="accessModeHint"
          />
          <UFormField
            v-else
            label="Who can see this folder?"
            hint="Choose All staff, or specific audiences such as Pastors, All Youth Officers, Youth Leaders or Zonal Officers."
          >
            <div class="grid gap-2 sm:grid-cols-2">
              <label
                v-for="audience in audienceChoices"
                :key="audience.value"
                class="flex cursor-pointer items-start gap-2 rounded-lg border border-gray-200 p-2 text-sm dark:border-gray-800"
              >
                <input
                  type="checkbox"
                  class="mt-0.5 size-4 accent-primary-600"
                  :checked="form.allowed_audiences.includes(audience.value)"
                  @change="toggleAudience(audience.value)"
                />
                <span>
                  <span class="block font-medium">{{ audience.label }}</span>
                  <span class="block text-xs text-gray-500">
                    {{ audience.hint }}
                  </span>
                </span>
              </label>
            </div>
          </UFormField>
          <UFormField label="Description (optional)">
            <UTextarea v-model="form.description" :rows="2" class="w-full" />
          </UFormField>
          <UCheckbox v-model="form.active" label="Active (visible in the portal)" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            :disabled="saving"
            @click="showForm = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save link"
            :loading="saving"
            @click="saveLink"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
