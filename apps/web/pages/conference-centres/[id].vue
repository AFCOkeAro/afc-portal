<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { ConferenceCentreDetail } from '~/server/api/conference-centres/[id].get'

/**
 * Conference Centre profile from /api/conference-centres/:id. Fail-closed
 * 404 for missing/out-of-scope; fetch errors render, never blank. Area/zone
 * admins can edit the centre leaders, address and notes here.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()
const api = useApi()
const permissions = usePermissions()
const id = String(route.params.id)

const {
  data,
  pending,
  error: loadError,
  refresh,
} = await useAsyncData(`conference-centre-${id}`, () =>
  api.get<ConferenceCentreDetail>(`/api/conference-centres/${id}`),
)

const canEdit = computed(() => permissions.can(COLLECTIONS.conferenceCentres, 'update'))
const showEdit = ref(false)
const editSaving = ref(false)
const editError = ref('')
const editLeader = ref('')
const editAvs = ref('')
const editElem = ref('')
const editAddress = ref('')
const editLocation = ref('')
const editYear = ref<number | null>(null)
const {
  personOptions: leaderOptions,
  personPending: leaderPending,
  onPersonSearch: onLeaderSearch,
} = usePersonSearch()
const {
  personOptions: avsOptions,
  personPending: avsPending,
  onPersonSearch: onAvsSearch,
} = usePersonSearch()
const {
  personOptions: elemOptions,
  personPending: elemPending,
  onPersonSearch: onElemSearch,
} = usePersonSearch()

function mergeCurrent(
  options: Array<{ label: string; value: string }>,
  personId: string | null,
  personName: string | null,
) {
  const items = [...options]
  if (personId && personName && !items.some((item) => item.value === personId)) {
    items.unshift({ label: personName, value: personId })
  }
  return items
}
const leaderItems = computed(() =>
  mergeCurrent(
    leaderOptions.value,
    data.value?.leader ?? null,
    data.value?.leader_name ?? null,
  ),
)
const avsItems = computed(() =>
  mergeCurrent(
    avsOptions.value,
    data.value?.avs_coordinator ?? null,
    data.value?.avs_coordinator_name ?? null,
  ),
)
const elemItems = computed(() =>
  mergeCurrent(
    elemOptions.value,
    data.value?.elementary_superintendent ?? null,
    data.value?.elementary_superintendent_name ?? null,
  ),
)

function openEdit(): void {
  editLeader.value = data.value?.leader ?? ''
  editAvs.value = data.value?.avs_coordinator ?? ''
  editElem.value = data.value?.elementary_superintendent ?? ''
  editAddress.value = data.value?.address ?? ''
  editLocation.value = data.value?.location ?? ''
  editYear.value = data.value?.year_started ?? null
  editError.value = ''
  showEdit.value = true
}
async function saveEdit(): Promise<void> {
  editSaving.value = true
  editError.value = ''
  try {
    await api.patch(`/api/conference-centres/${id}`, {
      leader: editLeader.value || null,
      avs_coordinator: editAvs.value || null,
      elementary_superintendent: editElem.value || null,
      address: editAddress.value.trim() || null,
      location: editLocation.value.trim() || null,
      year_started:
        editYear.value == null || Number.isNaN(Number(editYear.value))
          ? null
          : Number(editYear.value),
    })
    showEdit.value = false
    await refresh()
  } catch (cause) {
    editError.value =
      cause instanceof Error ? cause.message : 'Could not update the centre details'
  } finally {
    editSaving.value = false
  }
}
</script>

<template>
  <div>
    <div class="mb-4">
      <UButton
        to="/churches?kind=conference"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-arrow-left"
        label="Churches"
      />
    </div>

    <div v-if="pending" class="mt-8 flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <UAlert
      v-else-if="loadError"
      color="error"
      variant="subtle"
      title="Could not load this centre"
      :description="loadError.message"
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          label="Retry"
          @click="refresh()"
        />
      </template>
    </UAlert>

    <template v-else-if="data">
      <PageHeader :title="data.name" :description="`${data.code} · Conference Centre`">
        <template #actions>
          <UButton
            v-if="canEdit"
            color="neutral"
            variant="outline"
            icon="i-lucide-pencil"
            label="Edit leaders / details"
            @click="openEdit"
          />
          <UBadge
            :color="data.status === 'active' ? 'success' : 'neutral'"
            variant="subtle"
          >
            {{ data.status }}
          </UBadge>
        </template>
      </PageHeader>

      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <UCard>
          <template #header><h2 class="font-semibold">Overview</h2></template>
          <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt class="text-gray-500">Branch</dt>
              <dd>
                <NuxtLink
                  v-if="data.branch"
                  :to="`/branches/${data.branch}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.branch_name ?? data.branch }}
                </NuxtLink>
                <span v-else class="text-gray-500">—</span>
              </dd>
            </div>
            <div>
              <dt class="text-gray-500">Zone</dt>
              <dd>{{ data.zone_name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Centre leader</dt>
              <dd>
                <NuxtLink
                  v-if="data.leader"
                  :to="`/people/${data.leader}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.leader_name ?? 'Open profile' }}
                </NuxtLink>
                <span v-else class="text-gray-500">Not linked yet</span>
              </dd>
            </div>
            <div>
              <dt class="text-gray-500">Year started</dt>
              <dd>{{ data.year_started ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">AVS coordinator</dt>
              <dd>
                <NuxtLink
                  v-if="data.avs_coordinator"
                  :to="`/people/${data.avs_coordinator}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.avs_coordinator_name ?? 'Open profile' }}
                </NuxtLink>
                <span v-else class="text-gray-500">Not linked yet</span>
              </dd>
            </div>
            <div>
              <dt class="text-gray-500">Elementary superintendent</dt>
              <dd>
                <NuxtLink
                  v-if="data.elementary_superintendent"
                  :to="`/people/${data.elementary_superintendent}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.elementary_superintendent_name ?? 'Open profile' }}
                </NuxtLink>
                <span v-else class="text-gray-500">Not linked yet</span>
              </dd>
            </div>
            <div class="col-span-2">
              <dt class="text-gray-500">Address</dt>
              <dd>{{ data.address || 'No address on file' }}</dd>
            </div>
          </dl>
        </UCard>

        <UCard>
          <template #header><h2 class="font-semibold">Register notes</h2></template>
          <p class="whitespace-pre-line text-sm text-gray-600 dark:text-gray-300">
            {{ data.location ?? 'No notes.' }}
          </p>
        </UCard>
      </div>

      <UModal
        v-model:open="showEdit"
        title="Edit conference centre leaders"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="editError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not update the centre"
            :description="editError"
          />
          <div class="space-y-4">
            <UFormField label="Centre leader">
              <EntitySelect
                v-model="editLeader"
                :items="leaderItems"
                server-search
                :loading="leaderPending"
                placeholder="Type a name to search…"
                class="w-full"
                @update:search-term="onLeaderSearch"
              />
            </UFormField>
            <UFormField label="AVS coordinator">
              <EntitySelect
                v-model="editAvs"
                :items="avsItems"
                server-search
                :loading="avsPending"
                placeholder="Type a name to search…"
                class="w-full"
                @update:search-term="onAvsSearch"
              />
            </UFormField>
            <UFormField label="Elementary superintendent">
              <EntitySelect
                v-model="editElem"
                :items="elemItems"
                server-search
                :loading="elemPending"
                placeholder="Type a name to search…"
                class="w-full"
                @update:search-term="onElemSearch"
              />
            </UFormField>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Year started">
                <UInput v-model.number="editYear" type="number" class="w-full" />
              </UFormField>
              <UFormField label="Address">
                <UInput v-model="editAddress" class="w-full" />
              </UFormField>
            </div>
            <UFormField label="Notes">
              <UTextarea v-model="editLocation" :rows="3" class="w-full" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showEdit = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save centre"
              :loading="editSaving"
              @click="saveEdit"
            />
          </div>
        </template>
      </UModal>
    </template>

    <EmptyState
      v-else
      title="Centre not found"
      description="It does not exist or is outside your scope."
    />
  </div>
</template>
