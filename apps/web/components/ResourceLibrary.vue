<script setup lang="ts">
import { RESOURCE_KINDS, RESOURCE_ROLES } from '@afc/shared'

/**
 * Resource library (AFC-844): the approved shelf plus the approval queue.
 *
 * Only approved rows render as the library; pending items wait in the
 * queue for a manager (approve/reject). Uploads go to the resources
 * upload endpoint first and the file id rides the create (receipt
 * precedent); links carry their URL. Nothing renders without approval.
 */
interface Props {
  eventId: string
  canManage: boolean
}

const props = defineProps<Props>()

const api = useApi()

interface LibraryItem {
  id: string
  speaker: string | null
  speaker_name: string | null
  speaker_name_override?: string | null
  session_id: string | null
  session_name: string | null
  title: string
  source_type: string
  kind: string
  url: string | null
  file_id: string | null
  status: string
  visibility: string | null
  allowed_roles: string[] | null
}

interface SessionOption {
  id: string
  name: string
}

interface SpeakerOption {
  id: string
  name: string
}

const KIND_LABELS: Record<string, string> = {
  document: 'Document',
  spreadsheet: 'Spreadsheet',
  pdf: 'PDF',
  image: 'Image',
  video: 'Video',
  archive: 'Zip',
  other: 'Other',
}

const library = ref<LibraryItem[]>([])
const queue = ref<LibraryItem[]>([])
const libraryPending = ref(false)
const libraryError = ref('')
const speakers = ref<SpeakerOption[]>([])
const newItem = ref({
  title: '',
  kind: 'document',
  source_type: 'link',
  url: '',
  speaker: '',
  session: '',
  visibility: 'public',
  allowed_roles: [] as string[],
})
const VISIBILITY_OPTIONS = [
  { label: 'Public — appears on the event page', value: 'public' },
  { label: 'All staff', value: 'staff' },
  { label: 'Managers only', value: 'managers' },
  { label: 'Specific roles', value: 'roles' },
]
const ROLE_OPTIONS = RESOURCE_ROLES.map((role: string) => ({
  label: role
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter: string) => letter.toUpperCase()),
  value: role,
}))
const sessionOptions = ref<SessionOption[]>([])
const sessionFilter = ref('')
const sessionSelectItems = computed(() => [
  { label: 'Event-wide (all sessions)', value: '' },
  ...sessionOptions.value.map((row: SessionOption) => ({
    label: row.name,
    value: row.id,
  })),
])
const pickedFile = ref<File | null>(null)
const pickedName = ref('')
const itemSaving = ref(false)
const itemError = ref('')
const actionError = ref('')
const uploadProgress = ref<number | null>(null)
const uploadLoadedBytes = ref(0)
const uploadTotalBytes = ref(0)
const MAX_RESOURCE_UPLOAD_BYTES = 50 * 1024 * 1024
const RESOURCE_UPLOAD_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.odp,.ods,.rtf,.txt,.csv,.jpg,.jpeg,.png,.webp,.gif,.mp4,.webm,.zip'

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 KB'
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(value / 1024))} KB`
}

const uploadStatusLabel = computed(() => {
  if (uploadProgress.value === null) return ''
  if (uploadProgress.value >= 100) return 'Saving uploaded file…'
  return `Uploading ${uploadProgress.value}%`
})

const shareButtonLabel = computed(() => {
  if (!itemSaving.value) return 'Share resource'
  if (uploadProgress.value !== null) {
    return uploadProgress.value >= 100 ? 'Saving…' : `Uploading ${uploadProgress.value}%`
  }
  return 'Sharing…'
})

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}

function visibilityLabel(item: LibraryItem): string {
  const value = item.visibility ?? 'public'
  if (value === 'roles') {
    const roles = (item.allowed_roles ?? []).map((role) =>
      String(role).replace(/_/g, ' '),
    )
    return roles.length > 0 ? `Roles: ${roles.join(', ')}` : 'Specific roles'
  }
  if (value === 'staff') return 'All staff'
  if (value === 'managers') return 'Managers only'
  return 'Public'
}

function toggleRole(role: string, checked: boolean): void {
  const next = new Set(newItem.value.allowed_roles)
  if (checked) next.add(role)
  else next.delete(role)
  newItem.value.allowed_roles = [...next]
}

/** Only http(s) links render as links. Anything else (including a
 *  stored `javascript:` URL from before validation) renders as text. */
function isWebLink(value: unknown): boolean {
  return typeof value === 'string' && /^(https?:\/\/[^\s]+)$/i.test(value.trim())
}

function itemHref(item: LibraryItem): string {
  if (item.source_type === 'link' && item.url && isWebLink(item.url))
    return item.url.trim()
  if (item.source_type === 'upload' && item.file_id)
    return `/api/events/${props.eventId}/resources/file?file=${item.file_id}`
  return '#'
}

async function loadLibrary(): Promise<void> {
  libraryPending.value = true
  libraryError.value = ''
  try {
    const [approved, pending, speakerRows] = await Promise.all([
      api.get<{ data: LibraryItem[] }>(`/api/events/${props.eventId}/resources`),
      props.canManage
        ? api.get<{ data: LibraryItem[] }>(`/api/events/${props.eventId}/resources`, {
            query: { status: 'pending' },
          })
        : Promise.resolve({ data: [] as LibraryItem[] }),
      api
        .get<{ data: Array<{ id: string; name: string }> }>(
          `/api/events/${props.eventId}/speakers`,
        )
        .catch(() => ({ data: [] as Array<{ id: string; name: string }> })),
    ])
    library.value = approved.data ?? []
    queue.value = pending.data ?? []
    speakers.value = (speakerRows.data ?? []).map((row) => ({
      id: String(row.id),
      name: String(row.name ?? 'Speaker'),
    }))
  } catch (cause) {
    libraryError.value =
      (cause as { message?: string }).message ?? 'Could not load resources'
  } finally {
    libraryPending.value = false
  }
}

function pickFile(target: EventTarget | null): void {
  const files = (target as HTMLInputElement | null)?.files
  const first = files && files.length > 0 ? files[0] : null
  pickedFile.value = first
  pickedName.value = first?.name ?? ''
  uploadProgress.value = null
  uploadLoadedBytes.value = 0
  uploadTotalBytes.value = first?.size ?? 0
  itemError.value = ''
}

interface ResourceUploadPayload {
  data?: { id?: string; message?: string; fields?: Record<string, string> }
  statusMessage?: string
  message?: string
}

/** Upload with real browser progress events instead of an indeterminate spin. */
function uploadResourceFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    uploadProgress.value = 0
    uploadLoadedBytes.value = 0
    uploadTotalBytes.value = file.size
    xhr.open('POST', `/api/events/${encodeURIComponent(props.eventId)}/resources/upload`)
    xhr.withCredentials = true
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.timeout = 15 * 60 * 1000
    xhr.upload.onprogress = (event: ProgressEvent) => {
      if (!event.lengthComputable || event.total <= 0) return
      uploadLoadedBytes.value = event.loaded
      uploadTotalBytes.value = event.total
      uploadProgress.value = Math.min(99, Math.round((event.loaded / event.total) * 100))
    }
    xhr.upload.onload = () => {
      uploadLoadedBytes.value = file.size
      if (uploadTotalBytes.value <= 0) uploadTotalBytes.value = file.size
      uploadProgress.value = 100
    }
    xhr.onload = () => {
      let payload: ResourceUploadPayload | null = null
      try {
        payload = JSON.parse(xhr.responseText) as ResourceUploadPayload
      } catch {
        payload = null
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        const id = payload?.data?.id
        if (id) {
          resolve(String(id))
          return
        }
        reject(new Error('The upload response did not include a file id. Try again.'))
        return
      }
      if (xhr.status === 401) {
        reject(new Error('Your session has ended. Sign in again and retry the upload.'))
        return
      }
      if (xhr.status === 403) {
        reject(new Error('You do not have permission to upload resources on this event.'))
        return
      }
      if (xhr.status === 413) {
        reject(new Error('That file is too large. Maximum upload size is 50 MB.'))
        return
      }
      if (xhr.status >= 500) {
        reject(new Error('The upload failed on the server. Try again in a moment.'))
        return
      }
      const fieldMessage = payload?.data?.fields
        ? Object.values(payload.data.fields)[0]
        : undefined
      const message =
        fieldMessage ||
        payload?.data?.message ||
        payload?.statusMessage ||
        payload?.message
      reject(
        new Error(
          typeof message === 'string' && message.trim()
            ? message
            : 'Could not upload that file — check the type and try again.',
        ),
      )
    }
    xhr.onerror = () =>
      reject(new Error('Upload interrupted — check your connection and try again.'))
    xhr.ontimeout = () =>
      reject(new Error('Upload timed out — check your connection and try again.'))
    xhr.onabort = () => reject(new Error('Upload cancelled.'))
    const uploadBody = new FormData()
    uploadBody.append('file', file)
    xhr.send(uploadBody)
  })
}

async function loadSessions(): Promise<void> {
  try {
    const res = await api.get<{ data: Array<Record<string, unknown>> }>(
      '/api/attendance',
      {
        query: { event: props.eventId, limit: -1 },
      },
    )
    sessionOptions.value = (res.data ?? []).map((row) => ({
      id: String(row.id),
      name: String(row.session_name ?? row.session_date ?? 'Session'),
    }))
  } catch {
    sessionOptions.value = []
  }
}

const visibleLibrary = computed(() =>
  sessionFilter.value === ''
    ? library.value
    : sessionFilter.value === 'none'
      ? library.value.filter((item: LibraryItem) => !item.session_id)
      : library.value.filter(
          (item: LibraryItem) => item.session_id === sessionFilter.value,
        ),
)

async function addItem(): Promise<void> {
  if (newItem.value.title.trim() === '') {
    itemError.value = 'Name the resource.'
    return
  }
  if (newItem.value.source_type === 'link' && newItem.value.url.trim() === '') {
    itemError.value = 'Paste the link.'
    return
  }
  if (newItem.value.source_type === 'upload' && !pickedFile.value) {
    itemError.value = 'Choose a file to upload.'
    return
  }
  if (
    newItem.value.source_type === 'upload' &&
    pickedFile.value &&
    pickedFile.value.size > MAX_RESOURCE_UPLOAD_BYTES
  ) {
    itemError.value = 'That file is larger than 50 MB.'
    return
  }
  itemSaving.value = true
  itemError.value = ''
  try {
    let fileId: string | undefined
    if (newItem.value.source_type === 'upload' && pickedFile.value) {
      try {
        fileId = await uploadResourceFile(pickedFile.value)
      } catch (cause) {
        itemError.value =
          cause instanceof Error
            ? cause.message
            : 'Could not upload that file — check the type and try again.'
        return
      }
    }
    await api.post(`/api/events/${props.eventId}/resources`, {
      title: newItem.value.title.trim(),
      source_type: newItem.value.source_type,
      kind: newItem.value.kind,
      ...(newItem.value.source_type === 'link' ? { url: newItem.value.url.trim() } : {}),
      ...(fileId ? { file_id: fileId } : {}),
      ...(newItem.value.speaker === '' ? {} : { speaker: newItem.value.speaker }),
      ...(newItem.value.session === '' ? {} : { session: newItem.value.session }),
      visibility: newItem.value.visibility,
      allowed_roles:
        newItem.value.visibility === 'roles' ? newItem.value.allowed_roles : [],
    })
    newItem.value = {
      title: '',
      kind: 'document',
      source_type: 'link',
      url: '',
      speaker: '',
      session: '',
      visibility: 'public',
      allowed_roles: [],
    }
    pickedFile.value = null
    pickedName.value = ''
    await loadLibrary()
  } catch (cause) {
    itemError.value =
      (cause as { message?: string }).message ?? 'Could not share the resource'
  } finally {
    itemSaving.value = false
    uploadProgress.value = null
    uploadLoadedBytes.value = 0
    uploadTotalBytes.value = 0
  }
}

async function decide(
  id: string,
  status: 'pending' | 'approved' | 'rejected',
): Promise<void> {
  actionError.value = ''
  try {
    await api.patch(`/api/events/resources/${id}`, { status })
    await loadLibrary()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not record the decision'
  }
}
const EDIT_VISIBILITY_OPTIONS = VISIBILITY_OPTIONS.slice(0, 3)
async function updateVisibility(item: LibraryItem, visibility: string): Promise<void> {
  actionError.value = ''
  try {
    await api.patch(`/api/events/resources/${item.id}`, {
      visibility,
      allowed_roles: visibility === 'roles' ? (item.allowed_roles ?? []) : [],
    })
    await loadLibrary()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not change that visibility'
  }
}

async function updateSession(item: LibraryItem, sessionId: string): Promise<void> {
  actionError.value = ''
  try {
    await api.patch(`/api/events/resources/${item.id}`, {
      session: sessionId === '' ? null : sessionId,
    })
    await loadLibrary()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not change that session'
  }
}

const editingSpeakerId = ref<string | null>(null)
const speakerDraft = ref('')
const speakerSavingId = ref<string | null>(null)

function startSpeakerEdit(item: LibraryItem): void {
  actionError.value = ''
  editingSpeakerId.value = item.id
  speakerDraft.value = item.speaker_name_override ?? item.speaker_name ?? ''
}
function cancelSpeakerEdit(): void {
  editingSpeakerId.value = null
  speakerDraft.value = ''
}
async function saveSpeakerName(item: LibraryItem): Promise<void> {
  actionError.value = ''
  speakerSavingId.value = item.id
  try {
    const value = speakerDraft.value.trim()
    await api.patch(`/api/events/resources/${item.id}`, {
      speaker_name_override: value === '' ? null : value,
    })
    editingSpeakerId.value = null
    speakerDraft.value = ''
    await loadLibrary()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not change the speaker name'
  } finally {
    speakerSavingId.value = null
  }
}

async function removeItem(id: string): Promise<void> {
  actionError.value = ''
  try {
    await api.remove(`/api/events/resources/${id}`)
    await loadLibrary()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not remove the resource'
  }
}

onMounted(() => {
  void loadLibrary()
  void loadSessions()
})
</script>

<template>
  <div>
    <p
      v-if="libraryPending"
      role="status"
      aria-live="polite"
      class="text-sm text-gray-500"
    >
      Loading resources…
    </p>
    <p v-else-if="libraryError !== ''" class="text-sm text-red-600">{{ libraryError }}</p>
    <div v-else>
      <div class="mb-2">
        <USelect
          v-model="sessionFilter"
          :items="[
            { label: 'All resources', value: '' },
            { label: 'Event-wide', value: 'none' },
            ...sessionOptions.map((row: SessionOption) => ({
              label: row.name,
              value: row.id,
            })),
          ]"
          class="w-full sm:w-64"
          aria-label="Filter by session"
        />
      </div>
      <div v-if="visibleLibrary.length === 0">
        <UCard>
          <EmptyState
            title="No resources yet"
            description="Guidelines, handbooks, slides and media appear here once they're shared and approved."
          />
        </UCard>
      </div>
      <ul v-else class="space-y-2">
        <li
          v-for="item in visibleLibrary"
          :key="item.id"
          class="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
        >
          <UBadge color="neutral" variant="subtle">{{ kindLabel(item.kind) }}</UBadge>
          <USelect
            v-if="props.canManage && (item.visibility ?? 'public') !== 'roles'"
            :model-value="item.visibility ?? 'public'"
            :items="EDIT_VISIBILITY_OPTIONS"
            size="xs"
            class="w-40"
            :aria-label="`Visibility for ${item.title}`"
            @update:model-value="
              (value: string | number) => updateVisibility(item, String(value))
            "
          />
          <UBadge
            v-else
            :color="(item.visibility ?? 'public') === 'public' ? 'neutral' : 'warning'"
            variant="subtle"
          >
            {{ visibilityLabel(item) }}
          </UBadge>
          <USelect
            v-if="props.canManage"
            :model-value="item.session_id ?? ''"
            :items="sessionSelectItems"
            size="xs"
            class="w-52"
            :aria-label="`Session for ${item.title}`"
            @update:model-value="
              (value: string | number) => updateSession(item, String(value))
            "
          />
          <UBadge v-else-if="item.session_name" color="info" variant="subtle">{{
            item.session_name
          }}</UBadge>
          <span class="min-w-0 flex-1 truncate font-medium">{{ item.title }}</span>
          <span v-if="editingSpeakerId === item.id" class="flex items-center gap-1">
            <UInput
              v-model="speakerDraft"
              size="xs"
              maxlength="200"
              placeholder="Speaker name"
              aria-label="Speaker name"
              class="w-44"
              @keyup.enter="saveSpeakerName(item)"
            />
            <UButton
              size="xs"
              label="Save"
              :loading="speakerSavingId === item.id"
              @click="saveSpeakerName(item)"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              aria-label="Cancel speaker name edit"
              @click="cancelSpeakerEdit"
            />
          </span>
          <button
            v-else-if="props.canManage"
            type="button"
            class="inline-flex max-w-48 items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-xs text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
            :title="`Change speaker name for ${item.title}`"
            @click="startSpeakerEdit(item)"
          >
            <span class="truncate">Speaker: {{ item.speaker_name || 'Add name' }}</span>
            <UIcon name="i-lucide-pencil" class="size-3 shrink-0" />
          </button>
          <span
            v-else-if="item.speaker_name"
            class="hidden text-xs text-gray-500 sm:inline"
          >
            {{ item.speaker_name }}
          </span>
          <UButton
            v-if="isWebLink(item.url) || item.source_type === 'upload'"
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-external-link"
            label="Open"
            :to="itemHref(item)"
            target="_blank"
            rel="noopener"
          />
          <UBadge
            v-else
            color="neutral"
            variant="subtle"
            title="Link withheld: not a web URL"
            >No link</UBadge
          >
          <UButton
            v-if="props.canManage && item.status === 'approved'"
            size="xs"
            color="neutral"
            variant="ghost"
            label="Unpublish"
            @click="decide(item.id, 'pending')"
          />
          <UButton
            v-if="props.canManage"
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-x"
            :aria-label="`Remove ${item.title}`"
            @click="removeItem(item.id)"
          />
        </li>
      </ul>
    </div>
    <div v-if="props.canManage && queue.length > 0" class="mt-4">
      <h3 class="font-semibold">Awaiting approval ({{ queue.length }})</h3>
      <ul class="mt-2 space-y-2">
        <li
          v-for="item in queue"
          :key="item.id"
          class="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-gray-900"
        >
          <UBadge color="neutral" variant="subtle">{{ kindLabel(item.kind) }}</UBadge>
          <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
          <USelect
            v-if="(item.visibility ?? 'public') !== 'roles'"
            :model-value="item.visibility ?? 'public'"
            :items="EDIT_VISIBILITY_OPTIONS"
            size="xs"
            class="w-40"
            :aria-label="`Visibility for ${item.title}`"
            @update:model-value="
              (value: string | number) => updateVisibility(item, String(value))
            "
          />
          <UBadge v-else color="warning" variant="subtle">{{
            visibilityLabel(item)
          }}</UBadge>
          <USelect
            v-if="props.canManage"
            :model-value="item.session_id ?? ''"
            :items="sessionSelectItems"
            size="xs"
            class="w-52"
            :aria-label="`Session for ${item.title}`"
            @update:model-value="
              (value: string | number) => updateSession(item, String(value))
            "
          />
          <span v-if="editingSpeakerId === item.id" class="flex items-center gap-1">
            <UInput
              v-model="speakerDraft"
              size="xs"
              maxlength="200"
              placeholder="Speaker name"
              aria-label="Speaker name"
              class="w-44"
              @keyup.enter="saveSpeakerName(item)"
            />
            <UButton
              size="xs"
              label="Save"
              :loading="speakerSavingId === item.id"
              @click="saveSpeakerName(item)"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              aria-label="Cancel speaker name edit"
              @click="cancelSpeakerEdit"
            />
          </span>
          <button
            v-else-if="props.canManage"
            type="button"
            class="inline-flex max-w-48 items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-xs text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
            :title="`Change speaker name for ${item.title}`"
            @click="startSpeakerEdit(item)"
          >
            <span class="truncate">Speaker: {{ item.speaker_name || 'Add name' }}</span>
            <UIcon name="i-lucide-pencil" class="size-3 shrink-0" />
          </button>
          <span
            v-else-if="item.speaker_name"
            class="hidden text-xs text-gray-500 sm:inline"
          >
            {{ item.speaker_name }}
          </span>
          <UButton
            size="xs"
            color="success"
            variant="soft"
            label="Approve"
            @click="decide(item.id, 'approved')"
          />
          <UButton
            size="xs"
            color="error"
            variant="soft"
            label="Reject"
            @click="decide(item.id, 'rejected')"
          />
        </li>
      </ul>
    </div>
    <p v-if="actionError !== ''" class="mt-3 text-sm text-red-600">{{ actionError }}</p>
    <UCard v-if="props.canManage" class="mt-4">
      <template #header>
        <h3 class="font-semibold">Share a resource</h3>
        <p class="mt-1 text-xs text-gray-500">
          New items open pending — they appear above only after approval.
        </p>
      </template>
      <div class="grid gap-2 sm:grid-cols-2">
        <UFormField label="Title" class="sm:col-span-2">
          <UInput
            v-model="newItem.title"
            placeholder="e.g. Order of service"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Kind">
          <USelect
            v-model="newItem.kind"
            :items="
              RESOURCE_KINDS.map((kind: string) => ({
                label: kindLabel(kind),
                value: kind,
              }))
            "
            class="w-full"
          />
        </UFormField>
        <UFormField label="Source">
          <USelect
            v-model="newItem.source_type"
            :items="[
              { label: 'Link', value: 'link' },
              { label: 'File upload', value: 'upload' },
            ]"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="newItem.source_type === 'link'"
          label="URL"
          class="sm:col-span-2"
        >
          <UInput v-model="newItem.url" placeholder="https://…" class="w-full" />
        </UFormField>
        <UFormField v-else label="File" class="sm:col-span-2">
          <input
            type="file"
            class="text-sm"
            :accept="RESOURCE_UPLOAD_ACCEPT"
            :disabled="itemSaving"
            @change="pickFile($event.target)"
          />
          <p class="mt-1 text-xs text-gray-500">
            PDF, Word, PowerPoint, Excel, CSV, text, images, MP4/WebM or ZIP — up to 50
            MB.
          </p>
          <p v-if="pickedName !== ''" class="mt-1 text-xs text-gray-500">
            {{ pickedName }} · {{ formatBytes(pickedFile?.size ?? 0) }}
          </p>
          <div
            v-if="uploadProgress !== null"
            class="mt-3"
            role="status"
            aria-live="polite"
          >
            <div
              class="flex items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-300"
            >
              <span>{{ uploadStatusLabel }}</span>
              <span v-if="uploadTotalBytes > 0">
                {{ formatBytes(uploadLoadedBytes) }} / {{ formatBytes(uploadTotalBytes) }}
              </span>
            </div>
            <div
              class="mt-1 h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800"
              role="progressbar"
              aria-label="Resource upload progress"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="uploadProgress"
            >
              <div
                class="h-full rounded-full bg-primary-600 transition-[width] duration-200"
                :style="{ width: `${uploadProgress}%` }"
              />
            </div>
          </div>
        </UFormField>
        <UFormField label="Who can see it">
          <USelect
            v-model="newItem.visibility"
            :items="VISIBILITY_OPTIONS"
            class="w-full"
          />
        </UFormField>
        <div v-if="newItem.visibility === 'roles'" class="sm:col-span-2">
          <p class="mb-1 text-sm font-medium">Allowed roles</p>
          <div class="grid gap-1 sm:grid-cols-3">
            <UCheckbox
              v-for="role in ROLE_OPTIONS"
              :key="role.value"
              :model-value="newItem.allowed_roles.includes(role.value)"
              :label="role.label"
              @update:model-value="toggleRole(role.value, $event)"
            />
          </div>
        </div>
        <UFormField label="Session (optional)" class="sm:col-span-2">
          <USelect v-model="newItem.session" :items="sessionSelectItems" class="w-full" />
        </UFormField>
        <UFormField label="Shared by (speaker)" class="sm:col-span-2">
          <USelect
            v-model="newItem.speaker"
            :items="[
              { label: 'No speaker', value: '' },
              ...speakers.map((row: SpeakerOption) => ({
                label: row.name,
                value: row.id,
              })),
            ]"
            class="w-full"
          />
        </UFormField>
      </div>
      <UButton
        class="mt-3"
        :label="shareButtonLabel"
        icon="i-lucide-plus"
        :loading="itemSaving && uploadProgress === null"
        :disabled="itemSaving"
        @click="addItem"
      />
      <p v-if="itemError !== ''" class="mt-2 text-sm text-red-600">{{ itemError }}</p>
    </UCard>
  </div>
</template>
