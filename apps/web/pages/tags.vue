<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
/**
 * Tag Manager: the governed people-tag vocabulary.
 *
 * Tags are curated here (create, rename, retire); assignments live on
 * people.tags and are edited from the person page or the people bulk bar.
 * Renaming rewrites every assignment so a tag never forks; retiring strips
 * it everywhere and reports how many rows were cleaned. Departments
 * auto-register their name as a tag on creation.
 */

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()

interface TagRow {
  id: string
  name: string
  created_at: string | null
  in_use: number
}

const tags = ref<TagRow[]>([])
const pending = ref(true)
const error = ref('')
const newName = ref('')
const creating = ref(false)
const editingId = ref<string | null>(null)
const editName = ref('')
const saving = ref(false)
const actionError = ref('')
const actionNotice = ref('')
const deletingId = ref<string | null>(null)

async function load(): Promise<void> {
  pending.value = true
  error.value = ''
  try {
    const response = await api.get<{ data: TagRow[] }>('/api/tags')
    tags.value = response.data ?? []
  } catch (cause) {
    error.value = (cause as { message?: string }).message ?? 'Could not load tags'
  } finally {
    pending.value = false
  }
}

await load()

async function createTag(): Promise<void> {
  if (!newName.value.trim() || creating.value) return
  creating.value = true
  actionError.value = ''
  actionNotice.value = ''
  try {
    await api.post('/api/tags', { name: newName.value.trim() })
    newName.value = ''
    actionNotice.value = 'Tag created.'
    await load()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not create that tag'
  } finally {
    creating.value = false
  }
}

function beginRename(row: TagRow): void {
  editingId.value = row.id
  editName.value = row.name
  actionError.value = ''
}

function cancelRename(): void {
  editingId.value = null
  editName.value = ''
}

async function saveRename(row: TagRow): Promise<void> {
  if (!editName.value.trim() || saving.value) return
  saving.value = true
  actionError.value = ''
  actionNotice.value = ''
  try {
    const response = await api.patch<{ data: { name: string; moved: number } }>(
      `/api/tags/${row.id}`,
      { name: editName.value.trim() },
    )
    actionNotice.value = `Renamed to “${response.data.name}” on ${response.data.moved} ${response.data.moved === 1 ? 'person' : 'people'}.`
    editingId.value = null
    await load()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not rename that tag'
  } finally {
    saving.value = false
  }
}

async function removeTag(row: TagRow): Promise<void> {
  if (deletingId.value) return
  const ok = await confirmAction({
    title: 'Retire tag?',
    message: `Retire "${row.name}"? It will be removed from ${row.in_use} ${row.in_use === 1 ? 'person' : 'people'}.`,
    confirmLabel: 'Retire tag',
  })
  if (!ok) return
  deletingId.value = row.id
  actionError.value = ''
  actionNotice.value = ''
  try {
    const response = await api.remove<{ data: { cleaned: number } }>(
      `/api/tags/${row.id}`,
    )
    actionNotice.value = `Retired “${row.name}” — cleaned from ${response.data.cleaned} ${response.data.cleaned === 1 ? 'person' : 'people'}.`
    await load()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not retire that tag'
  } finally {
    deletingId.value = null
  }
}
</script>

<template>
  <div class="space-y-4">
    <SectionHubTabs group="admin" active="/tags" />
    <div>
      <h1 class="text-lg font-semibold">Tag Manager</h1>
      <p class="mt-1 text-sm text-gray-500">
        Governed vocabulary for people tags. Renaming rewrites every assignment; retiring
        strips the tag everywhere. Departments register their name here automatically when
        created.
      </p>
    </div>

    <UAlert
      v-if="actionError"
      color="error"
      variant="subtle"
      :description="actionError"
    />
    <UAlert
      v-if="actionNotice"
      color="success"
      variant="subtle"
      :description="actionNotice"
    />

    <UCard>
      <form class="flex flex-wrap items-end gap-2" novalidate @submit.prevent="createTag">
        <UFormField label="New tag" class="min-w-48 flex-1">
          <UInput
            v-model="newName"
            placeholder="e.g. sanitation"
            class="w-full"
            maxlength="40"
          />
        </UFormField>
        <UButton
          label="Create tag"
          icon="i-lucide-plus"
          :loading="creating"
          :disabled="!newName.trim()"
          type="submit"
        />
      </form>
    </UCard>

    <UCard>
      <p
        v-if="pending"
        role="status"
        aria-live="polite"
        class="py-6 text-center text-sm text-gray-500"
      >
        Loading tags…
      </p>
      <p v-else-if="error" class="py-6 text-center text-sm text-red-600">{{ error }}</p>
      <p v-else-if="tags.length === 0" class="py-6 text-center text-sm text-gray-500">
        No tags yet. Create the first one above — or create a department and watch its
        name appear here.
      </p>
      <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
        <li
          v-for="tag in tags"
          :key="tag.id"
          class="flex flex-wrap items-center gap-2 py-2"
        >
          <template v-if="editingId === tag.id">
            <UInput
              v-model="editName"
              maxlength="40"
              class="min-w-40 flex-1"
              :aria-label="`Rename ${tag.name}`"
              @keyup.enter="saveRename(tag)"
              @keyup.esc="cancelRename"
            />
            <UButton size="sm" label="Save" :loading="saving" @click="saveRename(tag)" />
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="cancelRename"
            />
          </template>
          <template v-else>
            <UBadge color="neutral" variant="subtle" size="lg">{{ tag.name }}</UBadge>
            <span class="text-xs text-gray-500"
              >{{ tag.in_use }} {{ tag.in_use === 1 ? 'person' : 'people' }}</span
            >
            <span class="ml-auto flex gap-1">
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-pencil"
                label="Rename"
                @click="beginRename(tag)"
              />
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-archive"
                label="Retire"
                :loading="deletingId === tag.id"
                @click="removeTag(tag)"
              />
            </span>
          </template>
        </li>
      </ul>
    </UCard>
  </div>
</template>
