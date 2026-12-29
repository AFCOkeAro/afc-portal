<script setup lang="ts">
/**
 * Member set-password alias (AFC-1403).
 *
 * The Meta-approved WhatsApp template (afc_member_setup_link_v3) links
 * here (/member/setup?token=…). This page carries no logic: it forwards
 * the token to /member/reset, the real set-password page, so the template
 * stays valid without a Meta re-review. Public like /member/reset
 * (auth.global.ts PUBLIC_ROUTES) since recipients arrive logged out.
 */
definePageMeta({ layout: 'auth' })

const route = useRoute()
const token = computed(() => {
  const value = route.query.token
  return typeof value === 'string' ? value.trim() : ''
})

await navigateTo(
  { path: '/member/reset', query: { token: token.value } },
  { replace: true },
)
</script>

<template>
  <div>
    <p>
      Taking you to set your password…
      <NuxtLink :to="{ path: '/member/reset', query: { token } }">Continue</NuxtLink>
    </p>
  </div>
</template>
