<script setup lang="ts">
/**
 * Event Drive panel (batch 61).
 *
 * Per-event Google Drive planning folders for internal collaboration. This is
 * deliberately separate from participant-facing Resources: files stay in Drive
 * and open/download through the existing signed Drive browse/file proxy.
 */
const props = defineProps<{ eventId: string }>()

const api = useApi()

interface EventDriveLink {
  id: string
  event: string
  label: string
  folder_id: string
  description: string | null
  sort_order: number
  active: boolean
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

const links = ref<EventDriveLink[]>([])
const canManage = ref(false)
const source = ref('')
const pending = ref(false)
const error = ref('')

const selectedLink = ref<EventDriveLink | null>(null)
const folderStack = ref<Array<{ id: string; name: string; access?: string }>>([])
const entries = ref<DriveEntry[]>([])
const browseSource = ref('')
const browseLoading = ref(false)
const browseError = ref('')
const entrySearch = ref('')

const visibleLinks = computed(() =>
  [...links.value]
    .filter((link: EventDriveLink) => canManage.value || link.active)
    .sort(
      (a: EventDriveLink, b: EventDriveLink) =>
        a.sort_order - b.sort_order || a.label.localeCompare(b.label),
    ),
)
const filteredEntries = computed(() => {
  const needle = entrySearch.value.trim().toLowerCase()
  const rows = [...entries.value].sort(
    (a, b) => Number(b.is_folder) - Number(a.is_folder) || a.name.localeCompare(b.name),
  )
  if (!needle) return rows
  return rows.filter((entry) => entry.name.toLowerCase().includes(needle))
})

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
function kindIcon(entry: DriveEntry): string {
  return KIND_ICONS[entry.kind] ?? 'i-lucide-file'
}
function formatSize(bytes: number | null): string {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
function formatModified(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString()
}

async function loadLinks(): Promise<void> {
  pending.value = true
  error.value = ''
  try {
    const res = await api.get<{
      data: EventDriveLink[]
      meta: { can_manage: boolean; source: string }
    }>(`/api/events/${props.eventId}/drive`)
    links.value = res.data ?? []
    canManage.value = res.meta?.can_manage === true
    source.value = res.meta?.source ?? ''
    if (
      selectedLink.value &&
      !visibleLinks.value.some(
        (link: EventDriveLink) => link.id === selectedLink.value?.id,
      )
    ) {
      selectedLink.value = null
      folderStack.value = []
      entries.value = []
    }
    if (!selectedLink.value && visibleLinks.value.length > 0) {
      openLink(visibleLinks.value[0]!)
    }
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not load Event Drive folders'
  } finally {
    pending.value = false
  }
}

async function loadFolder(folderId: string, access?: string): Promise<void> {
  browseLoading.value = true
  browseError.value = ''
  try {
    const query: Record<string, string> = { folder_id: folderId }
    if (access) query.access = access
    else if (selectedLink.value) {
      query.event = props.eventId
      query.link = selectedLink.value.id
    }
    const res = await api.get<{
      data: { folder_id: string; entries: DriveEntry[]; source: string }
    }>('/api/drive/browse', { query })
    entries.value = res.data.entries ?? []
    browseSource.value = res.data.source
    entrySearch.value = ''
  } catch (cause) {
    entries.value = []
    browseError.value =
      (cause as { message?: string }).message ?? 'Could not load this Drive folder.'
  } finally {
    browseLoading.value = false
  }
}

function openLink(link: EventDriveLink): void {
  selectedLink.value = link
  folderStack.value = [{ id: link.folder_id, name: link.label }]
  void loadFolder(link.folder_id)
}
function openEntry(entry: DriveEntry): void {
  if (entry.is_folder) {
    folderStack.value = [
      ...folderStack.value,
      { id: entry.id, name: entry.name, access: entry.browse_token },
    ]
    void loadFolder(entry.id, entry.browse_token)
    return
  }
  if (entry.view_url && typeof window !== 'undefined') {
    window.open(entry.view_url, '_blank', 'noopener')
  }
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

const showForm = ref(false)
const editing = ref<EventDriveLink | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  label: '',
  folder: '',
  description: '',
  sort_order: 0,
  active: true,
})
function openCreate(): void {
  editing.value = null
  formError.value = ''
  Object.assign(form, {
    label: '',
    folder: '',
    description: '',
    sort_order: 0,
    active: true,
  })
  showForm.value = true
}
function openEdit(link: EventDriveLink): void {
  editing.value = link
  formError.value = ''
  Object.assign(form, {
    label: link.label,
    folder: link.folder_id,
    description: link.description ?? '',
    sort_order: link.sort_order ?? 0,
    active: link.active,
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
    const res = await api.post<{ data: EventDriveLink }>(
      `/api/events/${props.eventId}/drive`,
      {
        ...(editing.value ? { id: editing.value.id } : {}),
        label: form.label.trim(),
        folder: form.folder.trim(),
        description: form.description.trim() || null,
        sort_order: Number(form.sort_order) || 0,
        active: form.active,
      },
    )
    showForm.value = false
    await loadLinks()
    const saved =
      links.value.find((link: EventDriveLink) => link.id === res.data.id) ??
      (res.data as EventDriveLink)
    if (saved?.id) openLink(saved)
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the Event Drive folder.'
  } finally {
    saving.value = false
  }
}
async function deleteLink(link: EventDriveLink): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Remove the Event Drive folder "${link.label}"?`)
  ) {
    return
  }
  error.value = ''
  try {
    await api.remove(`/api/events/${props.eventId}/drive/${link.id}`)
    if (selectedLink.value?.id === link.id) {
      selectedLink.value = null
      folderStack.value = []
      entries.value = []
    }
    await loadLinks()
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not remove the folder link.'
  }
}

onMounted(() => {
  void loadLinks()
})
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold">Event Drive</h2>
          <p class="mt-1 text-sm text-gray-500">
            Internal planning folders connected to this programme — separate from
            participant Resources. Files stay in Google Drive and open/download through
            the portal.
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-lucide-refresh-cw"
            label="Refresh"
            :loading="pending"
            @click="loadLinks()"
          />
          <UButton
            v-if="canManage"
            icon="i-lucide-plus"
            size="sm"
            label="Add planning folder"
            @click="openCreate()"
          />
        </div>
      </div>
    </template>

    <UAlert
      v-if="error"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Event Drive"
      :description="error"
    />

    <div
      v-if="pending && links.length === 0"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <EmptyState
      v-else-if="visibleLinks.length === 0"
      title="No Event Drive folder linked yet"
      description="Link a Google Drive folder for this programme's planning files (agenda, drafts, checklists). Participant-facing handouts belong on the Resources tab."
    >
      <UButton
        v-if="canManage"
        class="mt-4"
        icon="i-lucide-plus"
        label="Add planning folder"
        @click="openCreate()"
      />
    </EmptyState>
    <div v-else class="grid gap-4 lg:grid-cols-[19rem_1fr]">
      <div class="space-y-2">
        <button
          v-for="link in visibleLinks"
          :key="link.id"
          type="button"
          class="w-full rounded-xl border p-3 text-left transition"
          :class="
            selectedLink?.id === link.id
              ? 'border-primary-400 bg-primary-50 dark:border-primary-700 dark:bg-primary-950/40'
              : 'border-gray-200 hover:border-gray-300 dark:border-gray-800'
          "
          @click="openLink(link)"
        >
          <span class="flex items-start justify-between gap-2">
            <span class="font-medium text-gray-900 dark:text-white">{{
              link.label
            }}</span>
            <UBadge v-if="!link.active" color="neutral" variant="subtle" size="xs">
              inactive
            </UBadge>
          </span>
          <span
            v-if="link.description"
            class="mt-1 block text-xs text-gray-500 dark:text-gray-400"
          >
            {{ link.description }}
          </span>
          <span
            v-if="source === 'organiser'"
            class="mt-1 block text-[11px] text-gray-400"
          >
            Organiser access
          </span>
        </button>
      </div>

      <div class="min-w-0 rounded-xl border border-gray-200 p-3 dark:border-gray-800">
        <div
          v-if="selectedLink"
          class="flex flex-wrap items-center justify-between gap-2"
        >
          <div class="flex min-w-0 flex-wrap items-center gap-1 text-xs">
            <UButton
              v-if="folderStack.length > 1"
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-arrow-up"
              label="Up"
              @click="goUp()"
            />
            <button
              v-for="(crumb, index) in folderStack"
              :key="`${crumb.id}-${index}`"
              type="button"
              class="max-w-48 truncate rounded px-1.5 py-1 hover:bg-gray-100 dark:hover:bg-gray-800"
              :class="index === folderStack.length - 1 ? 'font-medium' : 'text-gray-500'"
              @click="openBreadcrumb(index)"
            >
              {{ crumb.name }}
            </button>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <UInput
              v-model="entrySearch"
              icon="i-lucide-search"
              placeholder="Search folder…"
              class="w-44"
              size="xs"
              aria-label="Search Event Drive folder"
            />
            <UButton
              v-if="canManage"
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-pencil"
              label="Edit link"
              @click="openEdit(selectedLink)"
            />
            <UButton
              v-if="canManage"
              size="xs"
              color="error"
              variant="ghost"
              icon="i-lucide-trash-2"
              label="Remove"
              @click="deleteLink(selectedLink)"
            />
          </div>
        </div>

        <UAlert
          v-if="browseError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not open this folder"
          :description="browseError"
        />
        <div v-else-if="browseLoading" class="flex justify-center py-8">
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>
        <template v-else>
          <p
            v-if="filteredEntries.length === 0"
            class="py-6 text-center text-sm text-gray-500"
          >
            {{ entrySearch ? 'No files match that search.' : 'This folder is empty.' }}
          </p>
          <ul v-else class="mt-3 divide-y divide-gray-100 text-sm dark:divide-gray-800">
            <li
              v-for="entry in filteredEntries"
              :key="entry.id"
              class="flex flex-wrap items-center gap-2 py-2"
            >
              <UIcon :name="kindIcon(entry)" class="size-4 shrink-0 text-gray-400" />
              <button
                v-if="entry.is_folder"
                type="button"
                class="min-w-0 flex-1 truncate text-left font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                @click="openEntry(entry)"
              >
                {{ entry.name }}
              </button>
              <span v-else class="min-w-0 flex-1 truncate">{{ entry.name }}</span>
              <span class="hidden text-xs text-gray-500 sm:inline">
                {{ formatModified(entry.modified) }}
                <span v-if="entry.size"> · {{ formatSize(entry.size) }}</span>
              </span>
              <span v-if="!entry.is_folder" class="flex shrink-0 gap-1">
                <UButton
                  v-if="entry.view_url"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-external-link"
                  label="Open"
                  :to="entry.view_url"
                  target="_blank"
                  rel="noopener"
                />
                <UButton
                  v-if="entry.download_url"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-download"
                  label="Download"
                  :to="entry.download_url"
                  target="_blank"
                  rel="noopener"
                />
              </span>
              <UButton
                v-else
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-chevron-right"
                :aria-label="`Open folder ${entry.name}`"
                @click="openEntry(entry)"
              />
            </li>
          </ul>
          <p v-if="browseSource" class="mt-2 text-[11px] text-gray-400">
            Drive source: {{ browseSource.replace('_', ' ') }}
          </p>
        </template>
      </div>
    </div>

    <UModal
      v-model:open="showForm"
      :title="editing ? 'Edit Event Drive folder' : 'Add Event Drive folder'"
      description="Connect a Google Drive folder used for internal planning files. These are not shown to attendees as Resources."
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3">
          <UFormField label="Folder label" required>
            <UInput
              v-model="form.label"
              placeholder="e.g. YSTC26 planning files"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Google Drive folder link or ID" required>
            <UInput
              v-model="form.folder"
              placeholder="https://drive.google.com/drive/folders/…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Description">
            <UTextarea
              v-model="form.description"
              :rows="2"
              placeholder="Internal agenda, drafts, checklists…"
              class="w-full"
            />
          </UFormField>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Sort order">
              <UInput
                v-model.number="form.sort_order"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Active">
              <UCheckbox v-model="form.active" label="Show this folder to event staff" />
            </UFormField>
          </div>
          <p v-if="formError !== ''" class="text-xs text-red-600">{{ formError }}</p>
          <div class="flex justify-end gap-2">
            <UButton
              label="Cancel"
              color="neutral"
              variant="ghost"
              @click="showForm = false"
            />
            <UButton
              :label="editing ? 'Save folder' : 'Add folder'"
              icon="i-lucide-check"
              :loading="saving"
              @click="saveLink()"
            />
          </div>
        </div>
      </template>
    </UModal>
  </UCard>
</template>
