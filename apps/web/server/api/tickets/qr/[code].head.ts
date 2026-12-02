import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import { ticketQrPng } from '../../../utils/ticket-delivery'

/**
 * HEAD companion for the public ticket QR.
 *
 * Some media fetchers (including link/image preview services) probe with HEAD
 * before the GET. Without this route the request fell through to the staff
 * page guard and answered 302 /login, which makes the image look unavailable
 * even though GET returns the PNG. Same validation and cache headers; no body.
 */
export default defineEventHandler((event) => {
  const raw = getRouterParam(event, 'code')
  const code = typeof raw === 'string' ? raw.trim() : ''
  if (!code || code.length > 64 || !/^[A-Za-z0-9._-]+$/.test(code)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid ticket code is required',
    })
  }
  const png = ticketQrPng(code, 16)
  setHeader(event, 'Content-Type', 'image/png')
  setHeader(event, 'Cache-Control', 'public, max-age=31536000, immutable')
  setHeader(event, 'Content-Length', png.length)
  event.node.res.statusCode = 200
  return ''
})
