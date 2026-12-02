import { createError, defineEventHandler, getQuery, setHeader } from 'h3'

/**
 * Meta WhatsApp webhook verification (GET).
 *
 * Meta calls this once when the callback URL is saved. The verify token is a
 * deploy secret (`NUXT_WHATSAPP_VERIFY_TOKEN`), never the app secret. The
 * challenge is echoed only when the token matches exactly.
 */
export default defineEventHandler((event) => {
  const query = getQuery(event)
  const mode = String(query['hub.mode'] ?? '')
  const token = String(query['hub.verify_token'] ?? '')
  const challenge = String(query['hub.challenge'] ?? '')
  const expected = String(useRuntimeConfig(event).whatsappVerifyToken ?? '')

  setHeader(event, 'Cache-Control', 'no-store')
  if (!expected) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The WhatsApp webhook verify token is not configured',
    })
  }
  if (mode !== 'subscribe' || token !== expected) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }
  return challenge
})
