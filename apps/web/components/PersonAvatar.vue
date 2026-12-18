<script setup lang="ts">
/**
 * PersonAvatar — inline person photo with an initials fallback (AFC-1058
 * cutover, forward-port of the AFC-927 shape onto the main tree).
 *
 * `photo` is the AFC-864 wire point: person photos do not exist yet, so
 * callers pass null and the avatar renders initials from `name`. When
 * photo storage lands, the list route attaches the file reference and this
 * component needs no change. `name` null renders a neutral placeholder —
 * raw ids are never rendered anywhere in this surface.
 */
const props = withDefaults(
  defineProps<{
    name?: string | null
    photo?: string | null
    /** Alias used by ProfileAvatar call sites; kept so either wire name works. */
    photoUrl?: string | null
    size?: 'xs' | 'sm' | 'md'
  }>(),
  { name: null, photo: null, photoUrl: null, size: 'xs' },
)

function initialsFor(name: string | null | undefined): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const first = parts[0] ?? ''
  if (first === '') return '?'
  if (parts.length === 1) return first.slice(0, 2).toUpperCase()
  const last = parts[parts.length - 1] ?? ''
  return (first.charAt(0) + last.charAt(0)).toUpperCase() || '?'
}

const initials = computed(() => initialsFor(props.name))
const photoSrc = computed(() => props.photo || props.photoUrl || null)
</script>

<template>
  <UAvatar
    :src="photoSrc ?? undefined"
    :alt="name ?? 'Team member'"
    :text="photoSrc ? undefined : initials"
    :size="size"
  />
</template>
