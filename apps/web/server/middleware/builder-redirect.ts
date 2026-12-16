/**
 * Builder singular-URL aliases (Dec 2026): the Metabase-style dashboard
 * pages live at /builder/dashboards and /builder/dashboards/:id; a typed
 * /builder/dashboard or /builder/dashboard/:id (the Metabase wording) is
 * redirected to the plural route instead of 404ing.
 */
export default defineEventHandler((event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return
  const url = event.path ?? ''
  const pathname = url.split('?')[0] ?? ''
  if (pathname === '/builder/dashboard' || pathname.startsWith('/builder/dashboard/')) {
    const query = url.includes('?') ? url.slice(url.indexOf('?')) : ''
    const target = pathname.replace('/builder/dashboard', '/builder/dashboards') + query
    return sendRedirect(event, target, 301)
  }
})
