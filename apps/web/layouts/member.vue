<script setup lang="ts">
const auth = useAuth()
const user = computed(() => auth.user.value)
const route = useRoute()
const inIframe = ref(false)
onMounted(() => {
  try {
    inIframe.value = window.self !== window.top
  } catch {
    inIframe.value = true
  }
})
const embeddedTelegram = computed(
  () => route.query.embed === 'telegram' || inIframe.value,
)
</script>

<template>
  <div
    v-if="embeddedTelegram"
    class="min-h-screen overflow-x-hidden bg-gray-50 p-3 dark:bg-gray-950"
  >
    <slot />
  </div>
  <div v-else class="min-h-screen bg-gray-50 dark:bg-gray-950">
    <header
      class="border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
    >
      <div
        class="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 p-3 sm:gap-4 sm:p-4"
      >
        <NuxtLink
          to="/member"
          class="min-w-0 text-sm font-semibold text-gray-900 sm:text-base dark:text-white"
        >
          Apostolic Faith Church Member
        </NuxtLink>
        <div class="flex shrink-0 items-center gap-3">
          <span class="hidden text-sm text-gray-500 sm:inline">
            {{ user?.firstName || user?.email }}
          </span>
          <UButton size="sm" variant="outline" label="Sign out" @click="auth.logout()" />
        </div>
      </div>
    </header>
    <main class="mx-auto w-full max-w-4xl p-3 sm:p-4">
      <slot />
    </main>
  </div>
</template>
