<script setup lang="ts">
/**
 * Legacy 2023–2026 comparison route. The comparison tables now live inside
 * the unified Church growth analytics page; keep the old URL working.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()
await navigateTo(
  {
    path: '/reports/church-growth',
    query: route.query,
  },
  { replace: true },
)
</script>
