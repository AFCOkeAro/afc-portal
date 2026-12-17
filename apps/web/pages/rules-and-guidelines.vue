<script setup lang="ts">
/**
 * Standing event Rules & Guidelines (AFC-1403, v6 ticket button).
 *
 * Public by design: the WhatsApp ticket links here, so the page renders
 * under the public layout with no session and no fetch. Content is the
 * standing house rules only — the same packing list and conduct lines the
 * team email carries — plus a pointer to the team email for event-specific
 * instructions. Nothing here names a registrant or a roster.
 */
definePageMeta({ layout: 'public' })

useHead({ title: 'Rules & Guidelines — Apostolic Faith Church, Oke Aro' })

const bring = [
  'Bible, pen and notepad',
  'Weather-appropriate clothing with modest dressing',
  'An outfit or accessory in your team colour for team bonding',
  'Personal toiletries and any medication you need',
]

const conduct = [
  'Check in with your QR code or ticket code on arrival.',
  'Follow the event team’s instructions on site at all times.',
  'Children stay with a parent or guardian for the whole event.',
  'Keep phones silent during ministrations and sessions.',
  'Leave every hall, room and compound cleaner than you met it.',
]
</script>

<template>
  <div>
    <PageHeader
      title="Rules & Guidelines"
      description="Standing rules for Apostolic Faith Church (Lagos North Area, Oke Aro) events. Your team email carries anything specific to your event."
    />

    <UCard>
      <h2 class="text-lg font-semibold">Check-in</h2>
      <p class="mt-2 text-sm leading-6 text-gray-600 dark:text-gray-400">
        Present the QR code from your ticket WhatsApp message or email at the welcome
        desk. If the camera cannot read it, type the ticket code instead — the code is the
        source of truth, not the image.
      </p>
    </UCard>

    <UCard class="mt-4">
      <h2 class="text-lg font-semibold">What to bring</h2>
      <ul
        class="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-gray-600 dark:text-gray-400"
      >
        <li v-for="item in bring" :key="item">{{ item }}</li>
      </ul>
    </UCard>

    <UCard class="mt-4">
      <h2 class="text-lg font-semibold">Conduct on site</h2>
      <ul
        class="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-gray-600 dark:text-gray-400"
      >
        <li v-for="rule in conduct" :key="rule">{{ rule }}</li>
      </ul>
    </UCard>

    <UCard class="mt-4">
      <h2 class="text-lg font-semibold">Questions</h2>
      <p class="mt-2 text-sm leading-6 text-gray-600 dark:text-gray-400">
        Reply to your team email or write to
        <a class="text-primary-600 underline" href="mailto:events@afcokearo.org">
          events@afcokearo.org </a
        >. Event-specific instructions always come with your team assignment — this page
        holds the standing rules only.
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <UButton to="/register" color="primary" label="Register for an event" />
        <UButton
          to="/membership"
          color="neutral"
          variant="outline"
          label="Church membership"
        />
        <UButton
          to="/calendar/public"
          color="neutral"
          variant="ghost"
          label="Public calendar"
        />
      </div>
    </UCard>
  </div>
</template>
