<script setup lang="ts">
/**
 * Redirect shim: the finance hub merged to /finance (board request Dec
 * 2026). Old links keep working.
 */
definePageMeta({ middleware: 'staff' })

await navigateTo('/finance?tab=dashboard', { replace: true })
</script>
