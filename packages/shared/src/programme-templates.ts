/**
 * Funeral and Wedding programme sample templates (Dec 2026).
 *
 * The sample songs are placeholders a branch can replace; the template rows
 * give the order of service with explicit song slots so no song is left
 * unnamed when a programme is prepared.
 */
export interface ProgrammeTemplateItem {
  label: string
  song?: boolean
  placeholder?: string
}

export const FUNERAL_SAMPLE_SONGS = [
  'Amazing Grace',
  'It Is Well With My Soul',
  'Abide With Me',
]

export const WEDDING_SAMPLE_SONGS = [
  'Great Is Thy Faithfulness',
  'How Great Thou Art',
  'The Wedding Song',
  'Amazing Grace',
]

export const FUNERAL_PROGRAMME_TEMPLATE: readonly ProgrammeTemplateItem[] = [
  { label: 'Processional', song: true, placeholder: 'Amazing Grace' },
  { label: 'Opening prayer' },
  { label: 'Hymn 1', song: true, placeholder: 'It Is Well With My Soul' },
  { label: 'Scripture reading' },
  { label: 'Choir ministration', song: true, placeholder: 'Abide With Me' },
  { label: 'Tribute' },
  { label: 'Message' },
  { label: 'Closing hymn', song: true, placeholder: 'Amazing Grace' },
  { label: 'Closing prayer and recessional' },
]

export const WEDDING_PROGRAMME_TEMPLATE: readonly ProgrammeTemplateItem[] = [
  { label: 'Processional', song: true, placeholder: 'The Wedding Song' },
  { label: 'Opening prayer' },
  { label: 'Praise and worship', song: true, placeholder: 'Great Is Thy Faithfulness' },
  { label: 'Scripture reading' },
  { label: 'Exchange of vows' },
  { label: 'Choir ministration', song: true, placeholder: 'How Great Thou Art' },
  { label: 'Message' },
  { label: 'Recessional', song: true, placeholder: 'Amazing Grace' },
]

/** Fill a programme template with selected songs (or placeholder songs). */
export function programmeTemplateLines(
  template: readonly ProgrammeTemplateItem[],
  songs: readonly string[] = [],
  sampleSongs: readonly string[] = [],
): Array<{ label: string; song: string | null }> {
  let songIndex = 0
  return template.map((item) => {
    if (!item.song) return { label: item.label, song: null }
    const selected = String(songs[songIndex] ?? '').trim()
    const fallback = String(
      item.placeholder ?? sampleSongs[songIndex] ?? `[Song ${songIndex + 1} title]`,
    )
    songIndex += 1
    return { label: item.label, song: selected || fallback }
  })
}
