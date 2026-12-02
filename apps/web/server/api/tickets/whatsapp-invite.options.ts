import { defineEventHandler, setResponseStatus } from 'h3'
import { applyPublicCors } from '../../utils/public-cors'

/** Browser preflight for the JSON WhatsApp Cloud invite POST. */
export default defineEventHandler((event) => {
  applyPublicCors(event)
  setResponseStatus(event, 204)
  return ''
})
