import type { H3Event } from 'h3'
import { useRuntimeConfig } from '#imports'

export type AppEnv = 'production' | 'preview' | 'development' | 'unknown'

export interface AppLockSettings {
  password: string
  secret: string
  env: AppEnv
  protect: 'all' | 'preview'
  noindex: boolean
  exclude: string[]
  cookie: { name: string, maxAge: number }
  rateLimit: false | { max: number, window: number }
  trustProxy: boolean
  loginPage: { title: string, description: string, accentColor: string, logo: string }
  baseURL: string
}

interface RuntimeAppLock extends Omit<AppLockSettings, 'env' | 'baseURL'> {
  env: string
}

// Read through a variable so bundlers never inline these at build time.
const env: Record<string, string | undefined> = process.env

export function getSettings(event: H3Event): AppLockSettings {
  const config = useRuntimeConfig(event)
  const appLock = config.appLock as unknown as RuntimeAppLock
  return {
    ...appLock,
    // Read on every request, so the password can change without a rebuild.
    password: env.APP_LOCK_PASSWORD || appLock.password || '',
    secret: env.APP_LOCK_SECRET || appLock.secret,
    env: detectEnv(env.APP_LOCK_ENV || appLock.env),
    protect: appLock.protect === 'preview' ? 'preview' : 'all',
    exclude: Array.isArray(appLock.exclude) ? appLock.exclude : [],
    baseURL: (config.app as { baseURL?: string } | undefined)?.baseURL || '/',
  }
}

/**
 * Works out which kind of deployment this is.
 * An explicit APP_LOCK_ENV always wins, then the hosting platform, then dev mode.
 */
export function detectEnv(override?: string): AppEnv {
  const value = override?.trim().toLowerCase()
  if (value) {
    if (value === 'production' || value === 'prod')
      return 'production'
    if (value === 'development' || value === 'dev' || value === 'local')
      return 'development'
    // Anything else (preview, staging, qa, test, ...) is a non-production deployment.
    return 'preview'
  }

  const vercel = env.VERCEL_ENV
  if (vercel === 'production' || vercel === 'preview' || vercel === 'development')
    return vercel

  const netlify = env.CONTEXT
  if (netlify === 'production')
    return 'production'
  if (netlify === 'deploy-preview' || netlify === 'branch-deploy')
    return 'preview'
  if (netlify === 'dev')
    return 'development'

  if (import.meta.dev)
    return 'development'

  return 'unknown'
}

/** Vercel and Netlify overwrite forwarding headers, so they can be trusted there. */
export function isTrustedProxy(settings: AppLockSettings): boolean {
  return settings.trustProxy || !!env.VERCEL || !!env.NETLIFY
}
