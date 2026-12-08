<script setup lang="ts">
/**
 * `/member/login` — the original member sign-in URL, kept for bookmarks and
 * emailed links. It renders the same shared form as the default `/login`
 * (AFC-1454); both surfaces route the signed-in member to `/member` and a
 * signed-in staff identity to `/dashboard`.
 */
definePageMeta({ layout: 'auth' })
</script>

<template>
  <MemberLoginForm />
</template>
