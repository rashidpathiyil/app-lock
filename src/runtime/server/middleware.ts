import { eventHandler, getRequestHeader, setResponseHeader, setResponseStatus } from 'h3'
import { sendLoginPage } from './lib/login-page'
import { getLockState, safeNext } from './lib/state'

export default eventHandler(async (event) => {
  const state = await getLockState(event)
  if (!state.blocked)
    return

  const accept = getRequestHeader(event, 'accept') || ''
  const isPageRequest = (event.method === 'GET' || event.method === 'HEAD') && accept.includes('text/html')

  if (isPageRequest) {
    // Keep the URL as it is; the form sends the visitor back here after login.
    const next = safeNext(event.node?.req?.originalUrl || event.path, state.settings)
    return sendLoginPage(event, state.settings, { status: 401, next })
  }

  setResponseStatus(event, 401)
  setResponseHeader(event, 'Content-Type', 'application/json')
  return { statusCode: 401, message: 'This site is password-protected.' }
})
