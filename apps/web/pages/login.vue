<script setup lang="ts">
/**
 * AFC-1454: `/login` is the portal's default sign-in — the member surface.
 * Anyone visiting the portal lands on a working member login; the middleware
 * routes each signed-in identity to its own shell (members to `/member`,
 * staff to `/dashboard`). The staff entrance lives separately at
 * `/staff/login`, linked from here.
 */
definePageMeta({ layout: 'auth' })
</script>

<template>
  <MemberLoginForm :staff-link="true" />
</template>
