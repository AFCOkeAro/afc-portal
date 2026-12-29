<script setup lang="ts">
definePageMeta({ middleware: 'staff' })

/** Delivery log merged into the Communications hub: this route now forwards
 *  to the Messages tab so bookmarks and nav entries keep working. */
await navigateTo('/communications/history?view=messages', { redirectCode: 301 })
</script>
