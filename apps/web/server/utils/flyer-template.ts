/**
 * Normalised per-event flyer template (AFC-1345).
 *
 * The admin sets the design, background and static text once per event. The
 * public confirmation page only personalises the photo and name. Keeping the
 * defaults and the bounds here means the admin route, the ticket context and
 * the standalone flyer context all agree on the shape.
 */
export const FLYER_DESIGNS = ['night', 'gold', 'light', 'custom'] as const
export type FlyerDesign = (typeof FLYER_DESIGNS)[number]

/** Typography presets: the paper the flyer is set in. */
export const FLYER_FONTS = ['classic', 'modern', 'editorial'] as const
export type FlyerFont = (typeof FLYER_FONTS)[number]

/** Composition presets: which side the portrait plate sits on and how the
 *  headline column is aligned. */
export const FLYER_LAYOUTS = ['classic', 'mirror', 'centred'] as const
export type FlyerLayout = (typeof FLYER_LAYOUTS)[number]

export interface FlyerTemplate {
  design: FlyerDesign
  /** Typeface pair. `classic` = Fraunces display + Figtree text. */
  fontPreset: FlyerFont
  /** Composition. `mirror` puts the portrait on the right, `centred` centres
   *  the headline and personal details. */
  layout: FlyerLayout
  backgroundUrl: string
  /** Custom palette; ignored by the three built-in designs. */
  accentColor: string
  backgroundColor: string
  inkColor: string
  /** Top-left strap line; empty hides the line entirely. */
  headerText: string
  /** Optional logo image (data URL or https). Empty uses the church seal. */
  logoUrl: string
  headline: string
  title: string
  subtitle: string
  footer1: string
  footer2: string
  footer3: string
  /** Event facts on the right side of the flyer. */
  showDate: boolean
  showLocation: boolean
  showFreeEntry: boolean
  showInviteLine: boolean
  dateText: string
  locationText: string
  freeText: string
  inviteText: string
  /** Let long registrant names/roles wrap instead of shrinking to one line. */
  nameWrap: boolean
  roleWrap: boolean
  /** Placeholder text for the public Role or company field. */
  rolePlaceholder: string
  /** Whether the public flyer form shows the Role or company field. */
  showRoleField: boolean
  /** Draw the white plate behind the logo. Off for transparent marks. */
  logoBackground: boolean
}

const MAX_BACKGROUND_BYTES = 2_500_000

function text(value: unknown, fallback: string, max: number): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.replace(/\s+/g, ' ').trim()
  return (trimmed || fallback).slice(0, max)
}

function color(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const hex = value.trim()
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toUpperCase() : fallback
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
  const fontPreset = (FLYER_FONTS as readonly string[]).includes(
    String(raw.fontPreset ?? ''),
  )
    ? (raw.fontPreset as FlyerFont)
    : 'classic'
  const layout = (FLYER_LAYOUTS as readonly string[]).includes(String(raw.layout ?? ''))
    ? (raw.layout as FlyerLayout)
    : 'classic'
  const fallbackSubtitle = eventTitle.trim() || 'Youth Summit + Teen Camp 2026'
  return {
    design,
    fontPreset,
    layout,
    backgroundUrl: background(raw.backgroundUrl),
    accentColor: color(raw.accentColor, '#F5BE00'),
    backgroundColor: color(raw.backgroundColor, '#090B19'),
    inkColor: color(raw.inkColor, '#FFFFFF'),
    // An empty header is a deliberate choice: spaces must not fall back to
    // the default line, or the admin can never remove it.
    headerText:
      typeof raw.headerText === 'string'
        ? raw.headerText.replace(/\s+/g, ' ').trim().slice(0, 120)
        : 'APOSTOLIC FAITH CHURCH · OKE ARO · PATHWAY',
    logoUrl: background(raw.logoUrl),
    headline: text(raw.headline, 'I’m attending', 80),
    title: text(raw.title, 'PATHWAY', 60),
    subtitle: text(raw.subtitle, fallbackSubtitle, 140),
    footer1: text(raw.footer1, 'Free entry · All are welcome', 120),
    footer2: text(raw.footer2, 'Register: afcokearo.org/ystc26', 120),
    footer3: text(raw.footer3, '#PATHWAY2026', 120),
    showDate: raw.showDate !== false,
    showLocation: raw.showLocation !== false,
    showFreeEntry: raw.showFreeEntry !== false,
    showInviteLine: raw.showInviteLine !== false,
    dateText: typeof raw.dateText === 'string' ? raw.dateText.slice(0, 80) : '',
    locationText:
      typeof raw.locationText === 'string' ? raw.locationText.slice(0, 120) : '',
    freeText: typeof raw.freeText === 'string' ? raw.freeText.slice(0, 80) : '',
    inviteText: typeof raw.inviteText === 'string' ? raw.inviteText.slice(0, 120) : '',
    nameWrap: raw.nameWrap === true,
    roleWrap: raw.roleWrap === true,
    rolePlaceholder: text(raw.rolePlaceholder, 'Role or company', 70),
    showRoleField: raw.showRoleField !== false,
    logoBackground: raw.logoBackground !== false,
  }
}

export function flyerTemplateBytes(template: FlyerTemplate): number {
  return JSON.stringify(template).length
}
