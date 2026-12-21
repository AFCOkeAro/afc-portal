/**
 * Staff guard.
 *
 * Refuses a session that has no staff role. `staff_role: 'none'` is a real state
 * — a Directus user created for the public registration flow has no staff role
 * — and such a user has a valid session and no capabilities at all. Without this
 * guard they would land on the dashboard with an empty navigation and no
 * explanation of why.
 *
 * Named middleware: applied per page with
 * `definePageMeta({ middleware: 'staff' })`.
 */
import { isMemberOnlyStaffRoles, userStaffRoles } from '@afc/shared'
import { isPublicKioskLeaf } from '~/utils/kiosk-public'

export default defineNuxtRouteMiddleware(async (to) => {
  /* Public kiosk/badge leaves live under the staff-guarded parent route
     (events/[id].vue) and must not inherit its redirect (AFC-1003). The
     global guard already vetted these fetch-less leaves. */
  if (isPublicKioskLeaf(to.path)) return
  const auth = useAuth()
  const session = await auth.ensureSession()
  if (!session) return navigateTo('/login', { replace: true })

  if (isMemberOnlyStaffRoles(userStaffRoles(session.user).map(String))) {
    const permissions = usePermissions()
    const capabilities = session.user.personId
      ? await permissions.load().catch(() => null)
      : null
    if (!capabilities?.positionalAccess) {
      return abortNavigation(
        createError({
          statusCode: 403,
          statusMessage:
            'This account has no staff role. Ask an area administrator for one. If access was just updated, sign out and sign back in.',
        }),
      )
    }
  }
})
