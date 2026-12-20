<template>
  <div class="flex min-h-screen flex-col bg-gray-50 dark:bg-gray-950">
    <header
      class="border-b border-gray-200 bg-white px-5 py-4 dark:border-gray-800 dark:bg-gray-900"
    >
      <div class="mx-auto flex max-w-3xl items-center justify-between gap-3 sm:gap-4">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-church" class="size-6 text-primary-500" />
          <span class="font-semibold">Apostolic Faith Church Portal</span>
        </div>
        <UBadge color="neutral" variant="subtle">Kiosk self check-in</UBadge>
      </div>
    </header>
    <main class="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-5">
      <slot />
    </main>
    <footer
      class="border-t border-gray-200 px-5 py-4 text-center text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400"
    >
      Apostolic Faith Church · Lagos North Area · One person at a time
    </footer>
  </div>
</template>
