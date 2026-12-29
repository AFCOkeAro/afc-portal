<script setup lang="ts">
/**
 * Deep-link redirect (Dec 2026): invitations moved inside each event
 * (programme page ?tab=invitations, All + My sub-tabs). /invites?event=<id>
 * lands on that event's Invitations tab; a bare /invites lands on the
 * programmes list so an event can be picked first.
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
