<script setup lang="ts">
/**
 * Reusable photo attachments panel for reports and events (Dec 2026).
 * Photos upload to Directus files (S3) and can be synced to a Google Photo
 * Album when Google OAuth credentials are configured on the server.
 */
interface PhotoRow {
  id: string
  file_id: string
  filename: string | null
  mime_type: string | null
  size_bytes: number | null
  caption: string | null
  google_photos_media_id: string | null
  google_photos_synced_at: string | null
  google_photos_error: string | null
  created_at: string | null
  url: string
}
interface AlbumRow {
  album_id: string
  album_title: string | null
  product_url: string | null
}
interface GoogleStatus {
  drive: { configured: boolean; mode: string }
  photos: { configured: boolean; missing: string[] }
}
interface SyncResult {
  album_id: string
  album_title: string | null
  product_url: string | null
  synced: number
  skipped: number
  failed: number
  errors: string[]
}

const props = withDefaults(
  defineProps<{
    entityType: string
    entityId: string
    canManage?: boolean
    heading?: string
  }>(),
  { canManage: false, heading: 'Photos' },
)

const api = useApi()
const photos = ref<PhotoRow[]>([])
const album = ref<AlbumRow | null>(null)
const loading = ref(false)
const uploading = ref(false)
const error = ref('')
const notice = ref('')
const syncError = ref('')
const syncing = ref(false)
const syncResult = ref<SyncResult | null>(null)
const googleStatus = ref<GoogleStatus | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const selectedNames = ref<string[]>([])

async function load(): Promise<void> {
  if (!props.entityId) return
  loading.value = true
  error.value = ''
  try {
    const res = await api.get<{
      data: PhotoRow[]
      meta?: { album?: AlbumRow | null }
    }>('/api/photos', {
      query: { entity_type: props.entityType, entity_id: props.entityId },
    })
    photos.value = res.data ?? []
    album.value = res.meta?.album ?? null
  } catch (cause) {
    error.value = (cause as { message?: string }).message ?? 'Could not load photos.'
  } finally {
    loading.value = false
  }
}
async function loadGoogleStatus(): Promise<void> {
  try {
    const res = await api.get<{ data: GoogleStatus }>('/api/photos/google-status')
    googleStatus.value = res.data
  } catch {
    googleStatus.value = null
  }
}
watch(
  () => [props.entityType, props.entityId],
  () => {
    syncResult.value = null
    syncError.value = ''
    notice.value = ''
    selectedNames.value = []
    void load()
  },
  { immediate: true },
)
onMounted(() => {
  void loadGoogleStatus()
})

function chooseFiles(): void {
  fileInput.value?.click()
}
async function onFilesPicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  if (files.length === 0) return
  error.value = ''
  notice.value = ''
  uploading.value = true
  selectedNames.value = files.map((file) => file.name)
  try {
    const body = new FormData()
    body.append('entity_type', props.entityType)
    body.append('entity_id', props.entityId)
    for (const file of files) body.append('photos', file)
    await api.post('/api/photos', body)
    notice.value = `${files.length} photo${files.length === 1 ? '' : 's'} uploaded.`
    await load()
  } catch (cause) {
    const err = cause as {
      message?: string
      data?: { fields?: Record<string, string>; message?: string }
      fields?: Record<string, string>
    }
    error.value =
      err.message ||
      err.data?.message ||
      err.fields?.photos ||
      err.data?.fields?.photos ||
      'Could not upload the photos.'
  } finally {
    uploading.value = false
    selectedNames.value = []
    input.value = ''
  }
}
async function removePhoto(photo: PhotoRow): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Remove ${photo.filename ?? 'this photo'}?`)
  ) {
    return
  }
  error.value = ''
  notice.value = ''
  try {
    await api.remove(`/api/photos/${photo.id}`)
    await load()
  } catch (cause) {
    error.value = (cause as { message?: string }).message ?? 'Could not remove the photo.'
  }
}
async function syncGoogle(): Promise<void> {
  syncing.value = true
  syncError.value = ''
  syncResult.value = null
  try {
    const res = await api.post<{ data: SyncResult }>('/api/photos/sync-google', {
      entity_type: props.entityType,
      entity_id: props.entityId,
    })
    syncResult.value = res.data
    await load()
  } catch (cause) {
    const err = cause as { message?: string; data?: { message?: string } }
    syncError.value =
      err.message || err.data?.message || 'Could not sync photos to Google Photos.'
  } finally {
    syncing.value = false
  }
}
function formatSize(bytes: number | null): string {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
const albumLink = computed(
  () => syncResult.value?.product_url || album.value?.product_url || null,
)
</script>

<template>
  <div>
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 class="text-sm font-semibold">{{ heading }}</h3>
        <p class="text-xs text-gray-500 dark:text-gray-400">
          Stored in S3 through Directus files. JPEG, PNG, WebP, GIF, HEIC or AVIF, up to
          15 MB each.
        </p>
      </div>
      <div v-if="canManage" class="flex flex-wrap items-center gap-2">
        <input
          ref="fileInput"
          type="file"
          accept="image/*"
          multiple
          class="hidden"
          @change="onFilesPicked"
        />
        <UButton
          size="xs"
          icon="i-lucide-upload"
          label="Upload photos"
          :loading="uploading"
          @click="chooseFiles"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-cloud-upload"
          label="Sync to Google Photos"
          :loading="syncing"
          :disabled="photos.length === 0 || googleStatus?.photos.configured === false"
          :title="
            googleStatus?.photos.configured === false
              ? 'Google Photos credentials are not configured on the server'
              : 'Upload unsynced photos to a Google Photo Album'
          "
          @click="syncGoogle"
        />
      </div>
    </div>

    <p
      v-if="googleStatus && !googleStatus.photos.configured && canManage"
      class="mb-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300"
    >
      Google Photos sync is not configured on the server yet. Add
      <code>GOOGLE_OAUTH_CLIENT_ID</code>, <code>GOOGLE_OAUTH_CLIENT_SECRET</code> and
      <code>GOOGLE_OAUTH_REFRESH_TOKEN</code> (with Google Photos append scope) to enable
      it.
    </p>
    <p v-if="notice" class="mb-2 text-sm text-green-700 dark:text-green-300">
      {{ notice }}
    </p>
    <UAlert
      v-if="error"
      class="mb-2"
      color="error"
      variant="subtle"
      :description="error"
    />
    <UAlert
      v-if="syncError"
      class="mb-2"
      color="error"
      variant="subtle"
      :description="syncError"
    />
    <UAlert
      v-if="syncResult"
      class="mb-2"
      color="success"
      variant="subtle"
      :title="`Synced to Google Photos: ${syncResult.synced} uploaded, ${syncResult.skipped} already synced${syncResult.failed ? `, ${syncResult.failed} failed` : ''}`"
      :description="
        syncResult.errors.length > 0
          ? syncResult.errors.join('; ')
          : syncResult.album_title || 'Google Photo Album updated'
      "
    />
    <p v-if="albumLink" class="mb-2 text-xs">
      <a
        :href="albumLink"
        target="_blank"
        rel="noopener"
        class="font-medium text-primary-600 hover:underline"
      >
        Open Google Photo Album
      </a>
    </p>

    <div
      v-if="loading"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-6"
    >
      <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-gray-400" />
    </div>
    <p v-else-if="photos.length === 0" class="text-sm text-gray-500">
      No photos attached yet.
    </p>
    <div v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <div
        v-for="photo in photos"
        :key="photo.id"
        class="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
      >
        <a :href="photo.url" target="_blank" rel="noopener" class="block">
          <img
            :src="photo.url"
            :alt="photo.filename ?? 'Report photo'"
            loading="lazy"
            class="h-40 w-full bg-gray-100 object-cover dark:bg-gray-800"
          />
        </a>
        <div class="p-2">
          <p class="truncate text-xs font-medium" :title="photo.filename ?? undefined">
            {{ photo.filename ?? 'Photo' }}
          </p>
          <div class="mt-1 flex flex-wrap items-center gap-1.5">
            <span v-if="photo.size_bytes" class="text-[11px] text-gray-500">
              {{ formatSize(photo.size_bytes) }}
            </span>
            <UBadge
              v-if="photo.google_photos_media_id"
              color="success"
              variant="subtle"
              size="xs"
            >
              Google Photos ✓
            </UBadge>
            <UBadge
              v-else-if="photo.google_photos_error"
              color="error"
              variant="subtle"
              size="xs"
              :title="photo.google_photos_error"
            >
              Sync failed
            </UBadge>
          </div>
          <div class="mt-2 flex flex-wrap items-center gap-1">
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-external-link"
              label="View"
              :to="photo.url"
              target="_blank"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-download"
              label="Download"
              :to="`${photo.url}?download=1`"
              target="_blank"
            />
            <UButton
              v-if="canManage"
              size="xs"
              color="error"
              variant="ghost"
              icon="i-lucide-trash-2"
              label="Remove"
              @click="removePhoto(photo)"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
