/**
 * Global auth guard.
 *
 * Runs on every navigation, server-side first, so an unauthenticated request for
 * a staff page never renders the staff shell — not even for the milliseconds
 * before hydration. The redirect target keeps the original path so the user
 * lands where they were going after signing in.
 *
 * `PUBLIC_ROUTES` is the public surface of the portal: the landing route, the
 * sign-in page, the registration form, the public event page under `/p`,
 * and the signed-out programme detail pages under `/programmes`. `/` is listed because it is the
 * router's own redirect stub — if it were guarded, an anonymous visitor would be
 * sent to `/login` with a `redirect` of `/`, which is `/login` again, forever.
 *
 * `/member/login` plus the two emailed member set-password pages
 * (`/member/forgot`, `/member/reset`) are public together (AFC-1314): the
 * set-password link in the email must land on a working page without a
 * session, and the request page feeds it. The reset page itself carries the
 * one-time token; the route guard never had a session to check there.
 *
 * `/programmes` is listed because the signed-out programme detail
 * (`pages/programmes/[id].vue`, AFC-871 slice 2) must render without a
 * session; its data comes from the session-free public detail endpoint, which
 * serves a section only at exactly `public` and fails everything else closed.
 * The `/programmes` prefix carries no staff surface — staff editors live under
 * `/events/[id].vue`, which stays guarded — so this widens the anonymous
 * surface by exactly one prefix.
 *
 * Two kiosk prefixes are public beside the named list: `/events/:id/kiosk`
 * and `/events/:id/badge`. The kiosk page POSTs through the existing
 * grant-gated check-in route with `mode: 'kiosk'` (no new endpoint); the
 * badge page does zero fetch and renders from query params only (no roster).
 * Staff `pages/events/[id].vue` (`middleware: 'staff'`) stays guarded — only
 * the two `/kiosk` and `/badge` leaves are open, never bare `/events/`.
 *
 * Anything not listed needs a session. Adding a route to this list is a security
 * decision, not a convenience, so it is a named constant rather than a pattern.
 */
import { isMemberOnlyStaffRoles, userStaffRoles } from '@afc/shared'
import { positionalRouteAllowed } from '~/utils/positional-modules'
import { isPublicKioskLeaf } from '~/utils/kiosk-public'
import { navigationPathAllowed } from '~/utils/navigation'

const PUBLIC_ROUTES = [
  '/',
  '/login',
  // AFC-1454: the staff entrance lives beside the member default.
  '/staff/login',
  '/staff/forgot',
  // Telegram mini app: authenticated by Telegram Web App initData, not a cookie.
  '/telegram/app',
  '/member/login',
  '/member/forgot',
  '/member/reset',
  '/member/setup',
  '/register',
  '/membership',
  '/mindshift-feedback',
  // Public branch churches quarterly report form (Dec 2026).
  '/church-quarterly-report',
  // Public branch youth monthly report form (Dec 2026).
  '/youth-monthly-report',
  '/p',
  '/programmes',
  '/speaker',
  // Branch attendance kiosk (AFC-1403): no login; the secret code is the key
  // and the only branch it can reach is the one the code was minted for.
  '/attendance/record',
  // Weekly attendance sheets (Dec 2026): ushers without staff accounts
  // open this with a standing branch/zone code; the PIN gate (server
  // cookie) is the access control and the page renders no data without it.
  '/attendance/weekly',
  // Standing event Rules & Guidelines (AFC-1403 v6 ticket button): linked
  // from the WhatsApp ticket, so it must render with no session. Static
  // standing rules only — no roster, no personal data, no fetch.
  '/rules-and-guidelines',
  // Public worker profile claim (board directive 2026-12-05): no login.
  // Exact '/workers/claim' only — the prefix check needs the trailing '/'
  // so the staff review queue at '/workers/claims' stays guarded.
  '/workers/claim',
  // Public branch requisition link, passcode-gated on the page itself.
  '/requisition',
  // Public AVS weekly report link shared with branch secretaries.
  '/avs-weekly-report',
  // Public calendar feed linked from public event and rules pages.
  '/calendar/public',
  // PWA offline fallback: the service worker installs while signed out.
  '/offline',
] as const

function isPublic(path: string): boolean {
  return (
    PUBLIC_ROUTES.some((route) => path === route || path.startsWith(`${route}/`)) ||
    isPublicKioskLeaf(path)
  )
}

export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuth()

  try {
    const session = await auth.ensureSession()

    const isMemberRoute = to.path === '/member' || to.path.startsWith('/member/')

    if (!session) {
      if (isPublic(to.path)) return
      return navigateTo('/login', { replace: true })
    }

    // Members have a people link but no staff role. They use the member shell
    // and never load the staff capability matrix. Event organisers are member
    // accounts listed on event_collaborators: they get the dedicated
    // /organiser workspace (the API verifies the assignment per request), not
    // the staff shell and not a forced redirect away from their events.
    const memberRoles = userStaffRoles(session.user).map(String)
    const isMember = isMemberOnlyStaffRoles(memberRoles) && Boolean(session.user.personId)
    const isOrganiserRoute = to.path === '/organiser' || to.path.startsWith('/organiser/')

    // A signed-in user has no business on the sign-in page. Sending them to the
    // dashboard rather than to `redirect` avoids a loop when `redirect` is
    // itself a login URL.
    if (to.path === '/login') {
      // Signed-in users always go to their own home. A redirect query from an
      // old bookmarked or stale login URL must not replay the last page.
      return navigateTo(isMember ? '/member' : '/dashboard', { replace: true })
    }

    if (to.path === '/member/login') {
      return navigateTo(isMember ? '/member' : '/dashboard', { replace: true })
    }
    // AFC-1454: the staff entrance sends a signed-in identity to its own
    // shell — a member at the staff URL has no business in the staff shell,
    // and a staff member re-entering it just goes home.
    if (to.path === '/staff/login') {
      return navigateTo(isMember ? '/member' : '/dashboard', { replace: true })
    }

    // Signed-in users may still open public forms (membership update, event
    // registration, feedback) without being bounced into a staff/member shell.
    if (isPublic(to.path) && to.path !== '/') return

    // Owner rule (Dec 2026): a member or staff login linked to a person record
    // with missing required profile details must finish registration before
    // continuing to any portal page. The completion page itself stays open.
    const embeddedTelegram = to.query.embed === 'telegram'
    if (
      auth.profileStatus.value?.missing_fields?.length &&
      to.path !== '/member/profile' &&
      !embeddedTelegram
    ) {
      return navigateTo(
        { path: '/member/profile', query: { required: '1' } },
        { replace: true },
      )
    }

    if (isMember) {
      if (isMemberRoute || isOrganiserRoute) return
      const memberPermissions = usePermissions()
      const memberCapabilities = await memberPermissions.load()
      if (!memberCapabilities.positionalAccess)
        return navigateTo('/member', { replace: true })
    }

    // Staff accounts linked to a person record can use the member self-service
    // pages (/member, /member/profile) to update their own record.
    if (isMemberRoute) {
      if (session.user.personId) return
      return navigateTo('/dashboard', { replace: true })
    }

    // Load capabilities here rather than in each page: the guard and the
    // navigation then answer from the same payload, so a link can never appear
    // that the guard would immediately refuse.
    const permissions = usePermissions()
    const capabilities = await permissions.load()
    if (
      to.path !== '/no-access' &&
      !isOrganiserRoute &&
      (!capabilities.scoped || capabilities.grants.length === 0)
    ) {
      return navigateTo('/no-access', { replace: true })
    }
    if (
      capabilities.positionalOnly &&
      !isOrganiserRoute &&
      !positionalRouteAllowed(to.path, capabilities)
    ) {
      return navigateTo('/no-access', { replace: true })
    }
    if (!navigationPathAllowed(to.path, permissions.can)) {
      if (to.path.startsWith('/events') && capabilities.organiser) {
        return navigateTo('/organiser', { replace: true })
      }
      return navigateTo('/dashboard', { replace: true })
    }
  } catch (cause) {
    // A broken session service must not present itself as "signed out" — that
    // would silently turn an outage into a logout for every user. Surface it.
    throw createError({
      statusCode: 503,
      statusMessage:
        cause instanceof Error
          ? `The portal could not confirm your session: ${cause.message}`
          : 'The portal could not confirm your session',
      fatal: true,
    })
  }
})
