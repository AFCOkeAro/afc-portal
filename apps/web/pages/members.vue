<script setup lang="ts">
/**
 * Deep-link alias (AFC-1452): people type /members for the member area (the
 * confirmation page copy says "member login", and "members" is the natural
 * plural). The member shell lives at /member.
 *
 * Two layers on purpose:
 *  - nuxt.config routeRules answers the direct hit (typed URL, emailed link)
 *    with a server-side 301 before any auth machinery runs.
 *  - This stub (no page middleware, so the global guard's own routing stays
 *    in charge) catches client-side navigations the router did not translate:
 *    an anonymous visitor is sent to sign-in by the guard, a signed-in
 *    member/staff member lands here and is redirected to /member, whose own
 *    guard routing then sends members to the member shell and staff to the
 *    dashboard.
 *
 * Before this existed, /members was an unknown route: it 302'd into the
 * STAFF login form with redirect=/members, which is the loop members
 * reported as "session ended" confusion.
 */
await navigateTo({ path: '/member' }, { replace: true, redirectCode: 301 })
</script>

<template>
  <div />
</template>
