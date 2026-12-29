<script setup lang="ts">
/**
 * Deep-link redirect (Dec 2026): My invitations moved inside each event —
 * open a programme, then its Invitations tab → "My invitations". With an
 * ?event= deep link it lands straight on that event's tab.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()
const eventId =
  typeof route.query.event === 'string' && route.query.event.length > 0
    ? route.query.event
    : null

await navigateTo(
  eventId
    ? { path: `/events/${eventId}`, query: { tab: 'invitations' } }
    : { path: '/events', query: { ...route.query } },
  { replace: true, redirectCode: 301 },
)
</script>

<template>
  <div />
</template>
