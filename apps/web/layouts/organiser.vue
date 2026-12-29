<script setup lang="ts">
const auth = useAuth()
const user = computed(() => auth.user.value)
</script>

<template>
  <div class="min-h-screen bg-gray-50 dark:bg-gray-950">
    <header
      class="border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
    >
      <div
        class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 p-4"
      >
        <NuxtLink to="/organiser" class="font-semibold text-gray-900 dark:text-white">
          Apostolic Faith Church · Event organiser
        </NuxtLink>
        <div class="flex flex-wrap items-center gap-2">
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            icon="i-lucide-calendar-days"
            label="My events"
            to="/organiser"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            icon="i-lucide-user"
            label="Member dashboard"
            to="/member"
          />
          <span class="hidden text-sm text-gray-500 sm:inline">
            {{ user?.firstName || user?.email }}
          </span>
          <UButton size="sm" variant="outline" label="Sign out" @click="auth.logout()" />
        </div>
      </div>
    </header>
    <main class="mx-auto max-w-6xl p-4">
      <slot />
    </main>
  </div>
</template>
