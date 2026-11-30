import { eventHandler, getRequestHeader, getRequestIP, getRequestProtocol, readBody, sendRedirect, setCookie, setResponseHeader } from 'h3'
import { isTrustedProxy } from './lib/config'
import { sendLoginPage } from './lib/login-page'
import { passwordMatches } from './lib/password'
import { clearFailures, clientKey, recordFailure, retryAfter } from './lib/rate-limit'
import { getLockState, safeNext } from './lib/state'
import { createToken } from './lib/token'

const MAX_BODY_BYTES = 16 * 1024
const MAX_PASSWORD_LENGTH = 1024

export default eventHandler(async (event) => {
  const state = await getLockState(event)
  const { settings } = state
  setResponseHeader(event, 'Cache-Control', 'no-store, private')

  if (Number(getRequestHeader(event, 'content-length') || 0) > MAX_BODY_BYTES)
    return sendLoginPage(event, settings, { status: 413, next: settings.baseURL, error: 'That request was too large. Please try again.' })

  let body: Record<string, unknown> | undefined
  try {
    const raw = await readBody(event)
    body = raw && typeof raw === 'object' ? raw as Record<string, unknown> : undefined
  }
  catch {
    body = undefined
  }

  const next = safeNext(body?.next, settings)

  // Nothing to unlock: just send the visitor on.
  if (!state.locked)
    return sendRedirect(event, next, 303)

  if (!body)
    return sendLoginPage(event, settings, { status: 400, next, error: 'Something went wrong. Please try again.' })

  const trusted = isTrustedProxy(settings)
  // Netlify puts the real visitor IP in its own header.
  const netlifyIp = process.env.NETLIFY ? getRequestHeader(event, 'x-nf-client-connection-ip') : undefined
  const key = clientKey(netlifyIp || getRequestIP(event, { xForwardedFor: trusted }))

  if (settings.rateLimit) {
    const wait = retryAfter(key, settings.rateLimit)
    if (wait > 0) {
      setResponseHeader(event, 'Retry-After', wait)
      return sendLoginPage(event, settings, { status: 429, next, error: `Too many wrong passwords. Try again in ${wait} seconds.` })
    }
  }

  const password = typeof body.password === 'string' ? body.password : ''
  const valid = password.length > 0
    && password.length <= MAX_PASSWORD_LENGTH
    && await passwordMatches(password, settings.password)

  if (!valid) {
    if (settings.rateLimit)
      recordFailure(key, settings.rateLimit)
    return sendLoginPage(event, settings, { status: 401, next, error: 'Wrong password. Please try again.' })
  }

  clearFailures(key)
  const token = await createToken(settings.secret, settings.password, settings.cookie.maxAge)
  setCookie(event, settings.cookie.name, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: getRequestProtocol(event, { xForwardedProto: trusted }) === 'https',
    path: settings.baseURL || '/',
    maxAge: settings.cookie.maxAge,
  })
  return sendRedirect(event, next, 303)
})
