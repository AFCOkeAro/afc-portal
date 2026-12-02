import { defineEventHandler, setResponseStatus } from 'h3'
import { applyPublicCors } from '../../utils/public-cors'

/** Browser preflight for the JSON email-invite POST from the WordPress page. */
export default defineEventHandler((event) => {
  applyPublicCors(event)
  setResponseStatus(event, 204)
  return ''
})
