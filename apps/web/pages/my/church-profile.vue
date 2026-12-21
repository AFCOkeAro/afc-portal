<script setup lang="ts">
/**
 * "My church profile" resolver: sends the signed-in user to their branch,
 * zone or area progress profile based on their linked scope.
 */
const api = useApi()
const { data, error } = await useAsyncData('my-church-profile-target', () =>
  api.get<{ data: { kind: string; id: string; path: string } }>('/api/me/church-profile'),
)
if (data.value?.data?.path) {
  await navigateTo(data.value.data.path, { replace: true })
}
</script>

<template>
  <div class="mx-auto max-w-lg py-12 text-center">
    <template v-if="error">
      <h1 class="text-lg font-semibold">My church profile is not available yet</h1>
      <p class="mt-2 text-sm text-gray-500">
        Ask an administrator to link your account to a branch, zone or area.
      </p>
      <UButton class="mt-4" to="/dashboard" label="Back to dashboard" />
    </template>
    <p v-else class="text-sm text-gray-500">Opening your church profile…</p>
  </div>
</template>
