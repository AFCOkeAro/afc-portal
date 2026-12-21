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
  <div v-if="embeddedTelegram" class="min-h-screen bg-gray-50 p-3 dark:bg-gray-950">
    <slot />
  </div>
  <div v-else class="min-h-screen bg-gray-50 dark:bg-gray-950">
    <header
      class="border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
    >
      <div class="mx-auto flex max-w-4xl items-center justify-between gap-4 p-4">
        <NuxtLink to="/member" class="font-semibold text-gray-900 dark:text-white">
          Apostolic Faith Church Member
        </NuxtLink>
        <div class="flex items-center gap-3">
          <span class="hidden text-sm text-gray-500 sm:inline">
            {{ user?.firstName || user?.email }}
          </span>
          <UButton size="sm" variant="outline" label="Sign out" @click="auth.logout()" />
        </div>
      </div>
    </header>
    <main class="mx-auto max-w-4xl p-4">
      <slot />
    </main>
  </div>
</template>
