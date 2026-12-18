<script setup lang="ts">
/**
 * Friendly dead-end for an account whose staff role has no module grants yet
 * or whose session has no branch/zone/area scope. Instead of opening pages
 * that then fail with a raw scope error, the shell shows this explanation and
 * a sign-out button (scope/role changes are picked up on the next sign-in).
 */
import { PageHeader } from '#components'

definePageMeta({ middleware: 'staff' })

const auth = useAuth()
const permissions = usePermissions()

async function signOut(): Promise<void> {
  permissions.reset()
  await auth.logout()
}
</script>

<template>
  <div class="mx-auto max-w-2xl">
    <PageHeader
      title="No modules assigned yet"
      description="This account is signed in, but its staff role has no module permissions or no area, zone or branch scope."
    />
    <UCard>
      <div class="space-y-3 text-sm text-gray-600 dark:text-gray-300">
        <p>
          Ask an administrator to assign the appropriate role/permissions and scope on
          <strong>Roles &amp; Permissions</strong>. If access was just changed, sign out
          and sign back in so the session refreshes.
        </p>
        <p v-if="permissions.grants.value.length > 0" class="text-xs text-gray-500">
          This session reports capabilities but no usable scope; your administrator may
          need to set your area, zone or branch.
        </p>
        <div class="pt-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-log-out"
            label="Sign out"
            @click="signOut"
          />
        </div>
      </div>
    </UCard>
  </div>
</template>
