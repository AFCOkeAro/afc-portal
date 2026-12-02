/**
 * Normalised per-event flyer template (AFC-1345).
 *
 * The admin sets the design, background and static text once per event. The
 * public confirmation page only personalises the photo and name. Keeping the
 * defaults and the bounds here means the admin route, the ticket context and
 * the standalone flyer context all agree on the shape.
 */
export const FLYER_DESIGNS = ['night', 'gold', 'light'] as const
export type FlyerDesign = (typeof FLYER_DESIGNS)[number]

export interface FlyerTemplate {
  design: FlyerDesign
  backgroundUrl: string
  headline: string
  title: string
  subtitle: string
  footer1: string
  footer2: string
  footer3: string
}

const MAX_BACKGROUND_BYTES = 2_500_000

function text(value: unknown, fallback: string, max: number): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.replace(/\s+/g, ' ').trim()
  return (trimmed || fallback).slice(0, max)
}

function background(value: unknown): string {
  if (typeof value !== 'string') return ''
  const url = value.trim()
  if (url === '') return ''
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(url)) {
    return url.length <= MAX_BACKGROUND_BYTES ? url : ''
  }
  if (/^https:\/\//i.test(url)) return url.slice(0, 2_000)
  return ''
}

export function normalizeFlyerTemplate(
  input: unknown,
  eventTitle: string,
): FlyerTemplate {
  const raw =
    input && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {}
  const design = (FLYER_DESIGNS as readonly string[]).includes(String(raw.design ?? ''))
    ? (raw.design as FlyerDesign)
    : 'night'
  const fallbackSubtitle = eventTitle.trim() || 'Youth Summit + Teen Camp 2026'
  return {
    design,
    backgroundUrl: background(raw.backgroundUrl),
    headline: text(raw.headline, 'I’m attending', 80),
    title: text(raw.title, 'PATHWAY', 60),
    subtitle: text(raw.subtitle, fallbackSubtitle, 140),
    footer1: text(raw.footer1, 'Free entry · All are welcome', 120),
    footer2: text(raw.footer2, 'Register: afcokearo.org/ystc26', 120),
    footer3: text(raw.footer3, '#PATHWAY2026', 120),
  }
}

export function flyerTemplateBytes(template: FlyerTemplate): number {
  return JSON.stringify(template).length
}
