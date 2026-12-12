<script setup lang="ts">
import type { BscDetail } from '~/server/api/bscs/[id].get'

/**
 * Bible Study Centre profile: real data from /api/bscs/:id (replaces the
 * AFC-461b stub that resolved BSC ids against /api/branches and always
 * missed). Fail-closed 404 for missing/out-of-scope; fetch errors render,
 * never blank.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()
const api = useApi()
const id = String(route.params.id)

const {
  data,
  pending,
  error: loadError,
  refresh,
} = await useAsyncData(`bsc-${id}`, () => api.get<BscDetail>(`/api/bscs/${id}`))
</script>

<template>
  <div>
    <div class="mb-4">
      <UButton
        to="/churches"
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
      <PageHeader :title="data.name" :description="`${data.code} · Bible Study Centre`">
        <template #actions>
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
                  :to="`/branches/${data.parent_branch}`"
                  class="text-primary-600 underline hover:text-primary-700"
                >
                  {{ data.parent_branch_name ?? data.parent_branch }}
                </NuxtLink>
              </dd>
            </div>
            <div>
              <dt class="text-gray-500">Zone</dt>
              <dd>{{ data.zone_name ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Leader</dt>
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
              <dt class="text-gray-500">Year founded</dt>
              <dd>{{ data.year_founded ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Property type</dt>
              <dd class="capitalize">{{ data.property_type ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-gray-500">Address</dt>
              <dd>{{ data.address ?? data.location ?? 'No address on file' }}</dd>
            </div>
          </dl>
        </UCard>

        <UCard>
          <template #header><h2 class="font-semibold">Register notes</h2></template>
          <p class="whitespace-pre-line text-sm text-gray-600 dark:text-gray-300">
            {{ data.history ?? 'No notes.' }}
          </p>
        </UCard>
      </div>
    </template>

    <EmptyState
      v-else
      title="Centre not found"
      description="It does not exist or is outside your scope."
    />
  </div>
</template>
