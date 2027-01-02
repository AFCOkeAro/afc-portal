/** Shared display helpers for birthday privacy (batch 171). */

export function formatWeekdayLong(value: string | null | undefined): string {
  if (!value) return ''
  const iso = String(value).slice(0, 10)
  const date = new Date(`${iso}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(undefined, { weekday: 'long' })
}

export function isBirthdayItem(item: {
  item_type?: string | null
  kind?: string | null
  type?: string | null
  label?: string | null
  title?: string | null
}): boolean {
  const values = [item.item_type, item.kind, item.type, item.label, item.title]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase())
  return values.some((value) => value === 'birthday' || value.includes('birthday'))
}
