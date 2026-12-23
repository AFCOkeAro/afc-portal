<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import TeachingRosterBoard from '~/components/TeachingRosterBoard.vue'

definePageMeta({ middleware: 'staff' })
</script>

<template>
  <div>
    <PageHeader
      title="Weekly Teaching Roster"
      description="Assign teachers and assistants for each Sunday across all classes. No permanent class teacher is stored; the same roster appears in Teacher's Conference."
    >
      <template #actions>
        <UButton
          to="/sunday-school"
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-arrow-left"
          label="Sunday School"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="sunday_school" active="/sunday-school/teaching-roster" />
    <TeachingRosterBoard />
  </div>
</template>
