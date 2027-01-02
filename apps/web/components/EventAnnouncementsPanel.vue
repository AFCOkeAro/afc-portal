<script setup lang="ts">
import { ref } from 'vue'

interface AnnouncementRow {
  id: string
  title?: string | null
  body: string
  category: string
  pinned?: boolean | null
  published_at?: string | null
  created_at?: string | null
}

const props = defineProps<{ eventId: string }>()
const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()
const rows = ref<AnnouncementRow[]>([])
const loading = ref(true)
const error = ref('')
const notice = ref('')
const saving = ref(false)
const busyId = ref<string | null>(null)
const form = ref({
  title: '',
  body: '',
  category: 'update',
  pinned: false,
})
const categories = [
  { label: 'Update', value: 'update' },
  { label: 'Session starting', value: 'session' },
  { label: 'Meal', value: 'meal' },
  { label: 'Urgent', value: 'urgent' },
  { label: 'General', value: 'general' },
]
const quickMessages = [
  'Next session is starting now.',
  'Meal is ready — please come to the dining hall.',
  'The next session starts in 15 minutes.',
  'Please return to the main hall.',
]

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const result = await api.get<{ data: AnnouncementRow[] }>(
      `/api/events/${props.eventId}/announcements`,
    )
    rows.value = result.data ?? []
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not load announcements.'
  } finally {
    loading.value = false
  }
}
await load()

function categoryLabel(value: string): string {
  return categories.find((entry) => entry.value === value)?.label ?? value
}
function formatWhen(value?: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}
async function publish(): Promise<void> {
  notice.value = ''
  error.value = ''
  if (!form.value.body.trim()) {
    error.value = 'Write the announcement first.'
    return
  }
  saving.value = true
  try {
    const result = await api.post<{ data: { notified?: number } }>(
      `/api/events/${props.eventId}/announcements`,
      {
        title: form.value.title.trim() || undefined,
        body: form.value.body.trim(),
        category: form.value.category,
        pinned: form.value.pinned,
      },
    )
    notice.value =
      (result.data.notified ?? 0) > 0
        ? `Published and sent to ${result.data.notified} Telegram attendee(s).`
        : 'Published to attendee updates.'
    form.value = { title: '', body: '', category: 'update', pinned: false }
    await load()
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not publish that announcement.'
  } finally {
    saving.value = false
  }
}
async function remove(row: AnnouncementRow): Promise<void> {
  const ok = await confirmAction({
    title: 'Remove announcement?',
    message: `Remove "${row.title || 'this announcement'}" from attendee updates?`,
    confirmLabel: 'Remove announcement',
  })
  if (!ok) return
  busyId.value = row.id
  error.value = ''
  try {
    await api.remove(`/api/events/${props.eventId}/announcements/${row.id}`)
    notice.value = 'Announcement removed.'
    await load()
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not remove that announcement.'
  } finally {
    busyId.value = null
  }
}
</script>

<template>
  <div class="space-y-4">
    <UCard>
      <template #header>
        <h2 class="text-sm font-semibold">Live attendee announcements</h2>
        <p class="text-xs text-gray-500">
          Publish updates for Telegram attendees. Linked attendees get a Telegram message
          and see it immediately in the mini app.
        </p>
      </template>
      <div class="space-y-3">
        <div class="flex flex-wrap gap-1">
          <UButton
            v-for="quick in quickMessages"
            :key="quick"
            size="xs"
            color="neutral"
            variant="outline"
            :label="quick"
            @click="form.body = quick"
          />
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Title (optional)">
            <UInput
              v-model="form.title"
              class="w-full"
              maxlength="160"
              placeholder="e.g. Next session"
            />
          </UFormField>
          <UFormField label="Category">
            <USelect v-model="form.category" :items="categories" class="w-full" />
          </UFormField>
        </div>
        <UFormField label="Message" required>
          <UTextarea
            v-model="form.body"
            :rows="3"
            class="w-full"
            maxlength="1000"
            placeholder="Meal is ready — please come to the dining hall."
          />
        </UFormField>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <UCheckbox v-model="form.pinned" label="Pin to top" />
          <UButton
            icon="i-lucide-send"
            label="Publish announcement"
            :loading="saving"
            @click="publish"
          />
        </div>
        <p v-if="notice" class="text-sm text-green-700">{{ notice }}</p>
        <UAlert v-if="error" color="error" variant="subtle" :description="error" />
      </div>
    </UCard>
    <UCard>
      <template #header>
        <h2 class="text-sm font-semibold">Published announcements</h2>
      </template>
      <p v-if="loading" role="status" aria-live="polite" class="text-sm text-gray-500">
        Loading announcements…
      </p>
      <p v-else-if="rows.length === 0" class="text-sm text-gray-500">
        No announcements published yet.
      </p>
      <ul v-else class="space-y-2">
        <li
          v-for="row in rows"
          :key="row.id"
          class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="font-semibold">
                <span v-if="row.pinned" class="mr-1" aria-label="Pinned">📌</span>
                {{ row.title || 'Announcement' }}
              </p>
              <p class="mt-1 whitespace-pre-line text-gray-600 dark:text-gray-300">
                {{ row.body }}
              </p>
              <p class="mt-1 text-xs text-gray-500">
                {{ categoryLabel(row.category) }} ·
                {{ formatWhen(row.published_at ?? row.created_at) }}
              </p>
            </div>
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              label="Remove"
              :loading="busyId === row.id"
              @click="remove(row)"
            />
          </div>
        </li>
      </ul>
    </UCard>
  </div>
</template>
