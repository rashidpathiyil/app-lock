import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { extname, isAbsolute, resolve as resolvePath } from 'node:path'
import { addServerHandler, createResolver, defineNuxtModule, useLogger } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { defu } from 'defu'

export interface ModuleOptions {
  /**
   * Master switch. When `false` the module does nothing at all.
   * The lock itself only turns on when `APP_LOCK_PASSWORD` is set.
   * @default true
   */
  enabled: boolean
  /**
   * Which deployments to lock when a password is set.
   * - `'all'`: every deployment that has a password (same as v1).
   * - `'preview'`: every deployment except production.
   * @default 'all'
   */
  protect: 'all' | 'preview'
  /**
   * Send `X-Robots-Tag: noindex, nofollow` on preview and development
   * deployments, and whenever the lock is on.
   * @default true
   */
  noindex: boolean
  /**
   * Paths that skip the lock, e.g. `['/api/webhooks/**']`.
   * `*` matches one path segment, `**` matches any number of segments.
   * @default []
   */
  exclude: string[]
  cookie: {
    /** @default 'app-lock' */
    name: string
    /** How long a login lasts, in seconds. @default 604800 (7 days) */
    maxAge: number
  }
  /**
   * Limit on wrong passwords per visitor, or `false` to turn it off.
   * @default { max: 5, window: 60 }
   */
  rateLimit: false | {
    /** Wrong passwords allowed per window. */
    max: number
    /** Window length in seconds. */
    window: number
  }
  /**
   * Trust `X-Forwarded-For` / `X-Forwarded-Proto` from a proxy you run.
   * Not needed on Vercel or Netlify, which are detected automatically.
   * @default false
   */
  trustProxy: boolean
  loginPage: {
    /** @default 'Password required' */
    title: string
    /** @default 'This site is private. Enter the password to continue.' */
    description: string
    /** Path to an image file (relative to the project root) or a `data:` URI. Embedded in the page. */
    logo?: string
    /** Button colour, as a hex value. @default '#00DC82' */
    accentColor: string
  }
}

const IMAGE_TYPES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
}

const STATIC_HANDLER_RE = /[\\/]nitropack[\\/]dist[\\/]runtime[\\/](?:internal[\\/])?static\.mjs$/

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'app-lock',
    configKey: 'appLock',
    compatibility: {
      nuxt: '^3.21.0 || ^4.0.0',
    },
  },
  defaults: {
    enabled: true,
    protect: 'all',
    noindex: true,
    exclude: [],
    cookie: {
      name: 'app-lock',
      maxAge: 60 * 60 * 24 * 7,
    },
    rateLimit: {
      max: 5,
      window: 60,
    },
    trustProxy: false,
    loginPage: {
      title: 'Password required',
      description: 'This site is private. Enter the password to continue.',
      accentColor: '#00DC82',
    },
  },
  setup(options, nuxt) {
    const logger = useLogger('app-lock')

    if (!options.enabled)
      return

    const { resolve } = createResolver(import.meta.url)

    // Everything goes into *private* runtime config, so it never reaches the browser.
    // Each value can be overridden at runtime with a NUXT_APP_LOCK_* variable.
    const runtimeConfig = nuxt.options.runtimeConfig as Record<string, unknown>
    runtimeConfig.appLock = defu(runtimeConfig.appLock as object | undefined, {
      // Filled at runtime from APP_LOCK_PASSWORD or NUXT_APP_LOCK_PASSWORD. Never baked into the build.
      password: '',
      // Signs the login cookie. Generated per build so every server instance shares it.
      // Set APP_LOCK_SECRET to keep logins valid across deploys.
      secret: randomBytes(32).toString('hex'),
      env: '',
      protect: options.protect,
      noindex: options.noindex,
      exclude: options.exclude,
      cookie: options.cookie,
      rateLimit: options.rateLimit,
      trustProxy: options.trustProxy,
      loginPage: {
        title: options.loginPage.title,
        description: options.loginPage.description,
        accentColor: /^#[\da-f]{3,8}$/i.test(options.loginPage.accentColor) ? options.loginPage.accentColor : '#00DC82',
        logo: readLogo(options.loginPage.logo, nuxt.options.rootDir, logger),
      },
    })

    // Runs on every request handled by the server: pages, /api, payloads and server routes.
    addServerHandler({
      middleware: true,
      handler: resolve('./runtime/server/middleware'),
    })

    addServerHandler({
      route: '/_app-lock/login',
      method: 'post',
      handler: resolve('./runtime/server/login.post'),
    })

    // Nitro serves `public/` and `/_nuxt/` files before any middleware runs.
    // On servers that serve those files themselves (e.g. `node-server`), wrap Nitro's
    // static handler so locked visitors fall through to the lock instead.
    // On Vercel, Netlify and other CDNs the files never reach the server, so this cannot help there.
    const statePath = resolve('./runtime/server/lib/state')
    let wrappedStatic = false
    nuxt.hook('nitro:init', (nitro) => {
      nitro.hooks.hook('rollup:before', (_nitro, rollupConfig) => {
        const plugins = (Array.isArray(rollupConfig.plugins) ? rollupConfig.plugins : [rollupConfig.plugins]).filter(Boolean)
        plugins.unshift({
          name: 'app-lock:static',
          transform(code: string, id: string) {
            if (!STATIC_HANDLER_RE.test(id.split('?')[0]!) || !code.includes('export default '))
              return null
            wrappedStatic = true
            return {
              code: `${code.replace('export default ', 'const __appLockStatic = ')}
import { defineStaticGuard as __appLockGuard } from ${JSON.stringify(statePath)}
export default __appLockGuard(__appLockStatic)
`,
              map: null,
            }
          },
        })
        rollupConfig.plugins = plugins
      })
      nitro.hooks.hook('compiled', () => {
        if (nitro.options.serveStatic && !wrappedStatic && !nitro.options.dev)
          logger.warn('Could not protect files in `public/` and `/_nuxt/`: they are served without a password on this server.')
      })
    })

    warnAboutUnprotectedRoutes(nuxt, logger)
  },
})

function readLogo(logo: string | undefined, rootDir: string, logger: ReturnType<typeof useLogger>): string {
  if (!logo)
    return ''
  if (logo.startsWith('data:image/'))
    return logo
  const path = isAbsolute(logo) ? logo : resolvePath(rootDir, logo)
  const type = IMAGE_TYPES[extname(path).toLowerCase()]
  if (!type || !existsSync(path)) {
    logger.warn(`loginPage.logo: could not read an image at "${logo}". The login page will show no logo.`)
    return ''
  }
  const data = readFileSync(path)
  if (data.byteLength > 100_000)
    logger.warn(`loginPage.logo is ${Math.round(data.byteLength / 1000)} KB. It is embedded in every login page, so keep it small.`)
  return `data:${type};base64,${data.toString('base64')}`
}

function warnAboutUnprotectedRoutes(nuxt: Nuxt, logger: ReturnType<typeof useLogger>) {
  nuxt.hook('nitro:config', (config) => {
    if (nuxt.options.dev)
      return

    if ((nuxt.options as { _generate?: boolean })._generate || config.static) {
      logger.warn('`nuxt generate` outputs plain HTML files. app-lock cannot protect a fully static site.')
      return
    }

    const rules = { ...nuxt.options.routeRules, ...config.routeRules } as Record<string, Record<string, unknown>>
    const prerendered = Object.entries(rules).filter(([, r]) => r.prerender).map(([p]) => p)
    const cached = Object.entries(rules).filter(([, r]) => r.isr || r.swr || r.cache).map(([p]) => p)
    const prerenderRoutes = config.prerender?.routes?.filter(r => r !== '/200.html' && r !== '/404.html') || []

    if (prerendered.length || prerenderRoutes.length)
      logger.warn(`Prerendered routes are served as plain files and skip the lock: ${[...prerendered, ...prerenderRoutes].join(', ')}`)
    if (cached.length)
      logger.warn(`Routes with isr/swr/cache rules can be served from a cache that skips the lock: ${cached.join(', ')}`)
  })
}
