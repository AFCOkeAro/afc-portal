<script setup lang="ts">
/**
 * Redirect shim: the report lives on /attendance (combined register, Dec
 * 2026). Old links and the CSV entry point keep working.
 */
definePageMeta({ middleware: 'staff' })

await navigateTo('/attendance?tab=attendance', { replace: true })
</script>
