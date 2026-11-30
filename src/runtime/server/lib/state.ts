import type { EventHandler, H3Event } from 'h3'
import { eventHandler, getCookie, setResponseHeader } from 'h3'
import { type AppEnv, type AppLockSettings, getSettings } from './config'
import { verifyToken } from './token'

export interface LockState {
  settings: AppLockSettings
  env: AppEnv
  /** A password is set and this deployment should be locked. */
  locked: boolean
  /** The visitor has a valid login cookie. */
  unlocked: boolean
  /** This request must be stopped. */
  blocked: boolean
  noindex: boolean
}

const STATE_KEY = '_appLock'
const LOGIN_PATH = '/_app-lock/login'

/**
 * Works out the lock decision once per request and applies the shared headers.
 * Used by the middleware, the login route and the static file guard.
 */
export async function getLockState(event: H3Event): Promise<LockState> {
  const cached = event.context[STATE_KEY] as LockState | undefined
  if (cached)
    return cached

  const settings = getSettings(event)
  const { env } = settings

  // Production is only skipped in 'preview' mode. An unknown deployment stays locked.
  const locked = !!settings.password && !(settings.protect === 'preview' && env === 'production')
  const noindex = settings.noindex && (env === 'preview' || env === 'development' || locked)

  let unlocked = false
  let blocked = false
  if (locked) {
    const path = requestPath(event)
    const bypass = path === loginPath(settings) || isExcluded(path, settings)
    if (!bypass) {
      unlocked = await verifyToken(getCookie(event, settings.cookie.name), settings.secret, settings.password)
      blocked = !unlocked
    }
  }

  if (noindex)
    setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  if (blocked)
    setResponseHeader(event, 'Cache-Control', 'no-store, private')

  const state: LockState = { settings, env, locked, unlocked, blocked, noindex }
  event.context[STATE_KEY] = state
  return state
}

/** Wraps Nitro's static file handler so locked visitors fall through to the lock. */
export function defineStaticGuard(staticHandler: EventHandler): EventHandler {
  return eventHandler(async (event) => {
    const state = await getLockState(event)
    if (state.blocked)
      return
    return staticHandler(event)
  })
}

export function loginPath(settings: AppLockSettings): string {
  return joinBase(settings.baseURL, LOGIN_PATH)
}

export function joinBase(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}${path}`
}

/** The full, raw request path (including any baseURL), without the query string. */
function requestPath(event: H3Event): string {
  const url = event.node?.req?.originalUrl || event.node?.req?.url || event.path || '/'
  return url.split(/[?#]/)[0] || '/'
}

const patternCache = new Map<string, RegExp>()

/**
 * Matches a path against the `exclude` patterns.
 * Paths with dot segments, backslashes or encoded characters never match,
 * so tricks like `/public/../secret` cannot slip past the lock.
 */
export function isExcluded(path: string, settings: Pick<AppLockSettings, 'exclude' | 'baseURL'>): boolean {
  if (!settings.exclude.length)
    return false
  if (/(?:^|\/)\.\.?(?:\/|$)|\\|%/.test(path))
    return false
  const base = settings.baseURL.replace(/\/+$/, '')
  const relative = base && path.startsWith(base) ? path.slice(base.length) || '/' : path
  return settings.exclude.some((pattern) => {
    let regex = patternCache.get(pattern)
    if (!regex) {
      const source = pattern
        .split(/(\*\*|\*)/)
        .map(part => part === '**' ? '.*' : part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('')
      regex = new RegExp(`^${source}$`)
      patternCache.set(pattern, regex)
    }
    return regex.test(relative)
  })
}

/** Only same-site paths are allowed as the post-login destination. */
export function safeNext(value: unknown, settings: Pick<AppLockSettings, 'baseURL'>): string {
  const fallback = settings.baseURL || '/'
  if (typeof value !== 'string' || value.length > 2048)
    return fallback
  // eslint-disable-next-line no-control-regex
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\u0000-\u001F\u007F]/.test(value))
    return fallback
  try {
    const url = new URL(value, 'http://app-lock.invalid')
    if (url.origin !== 'http://app-lock.invalid')
      return fallback
    if (url.pathname === loginPath(settings as AppLockSettings))
      return fallback
    return `${url.pathname}${url.search}${url.hash}`
  }
  catch {
    return fallback
  }
}
