import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { form, HTML, login, startServer, type TestServer } from './utils'

const PASSWORD = 'correct horse battery staple'

describe('locked site', () => {
  let server: TestServer

  beforeAll(async () => {
    server = await startServer({
      APP_LOCK_PASSWORD: PASSWORD,
      NUXT_APP_LOCK_LOGIN_PAGE_TITLE: 'Fixture <script>alert(1)</script>',
    })
  })
  afterAll(() => server?.stop())

  it('shows the login page instead of the site, with a 401', async () => {
    const res = await server.fetch('/secret', { headers: HTML })
    const html = await res.text()
    expect(res.status).toBe(401)
    expect(html).toContain('<form method="post" action="/_app-lock/login">')
    expect(html).toContain('name="next" value="/secret"')
    expect(html).not.toContain('secret page')
    expect(res.headers.get('cache-control')).toContain('no-store')
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(res.headers.get('content-security-policy')).toContain('frame-ancestors \'none\'')
    expect(res.headers.get('www-authenticate')).toBeNull()
  })

  it('escapes configured text on the login page', async () => {
    const html = await (await server.fetch('/', { headers: HTML })).text()
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('Fixture &lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('blocks API routes', async () => {
    const res = await server.fetch('/api/data')
    expect(res.status).toBe(401)
    expect(await res.text()).not.toContain('api-data')
    expect(res.headers.get('cache-control')).toContain('no-store')
  })

  it('blocks payload and error routes', async () => {
    expect((await server.fetch('/_payload.json')).status).toBe(401)
    expect((await server.fetch('/__nuxt_error?statusCode=404')).status).toBe(401)
  })

  it('blocks files in public/ and /_nuxt/ on the node server', async () => {
    const res = await server.fetch('/secret.txt')
    expect(res.status).toBe(401)
    expect(await res.text()).not.toContain('static-secret')

    // Find a real build asset by logging in once and reading the page.
    const cookie = await login(server, PASSWORD)
    const html = await (await server.fetch('/', { headers: { ...HTML, cookie } })).text()
    const asset = html.match(/\/_nuxt\/[\w.-]+\.js/)?.[0]
    expect(asset).toBeTruthy()
    expect((await server.fetch(asset!)).status).toBe(401)
    expect((await server.fetch(asset!, { headers: { cookie } })).status).toBe(200)
  })

  it('lets excluded paths through, but not with path tricks', async () => {
    expect((await server.fetch('/api/public/ping')).status).toBe(200)
    expect((await server.raw('/api/public/../data')).status).toBe(401)
    expect((await server.raw('/api/public/%2e%2e/data')).status).toBe(401)
    expect((await server.raw('/api/public\\..\\data')).status).toBe(401)
  })

  it('forwards the login to the site\'s own API during server rendering', async () => {
    const cookie = await login(server, PASSWORD)
    const page = async (path: string) => (await server.fetch(path, { headers: { ...HTML, cookie } })).text()
    expect(await page('/use-fetch')).toContain('use-fetch:api-data')
    expect(await page('/request-fetch')).toContain('request-fetch:api-data')
    expect(await (await server.fetch('/api/proxy', { headers: { cookie } })).json()).toEqual({ secret: 'api-data' })
    // Plain $fetch on the server sends no cookie, so it is locked out (documented in MIGRATION.md).
    expect(await page('/plain-fetch')).toContain('plain-fetch::401')
  })

  describe('cookie forgery', () => {
    const forged = [
      ['v1 cookie', 'isUnlocked=true'],
      ['random value', 'app-lock=hello'],
      ['random token', 'app-lock=eyJ2IjoxfQ.c2lnbmF0dXJl'],
      ['empty', 'app-lock='],
    ]
    for (const [name, cookie] of forged) {
      it(`rejects a ${name}`, async () => {
        expect((await server.fetch('/api/data', { headers: { cookie: cookie! } })).status).toBe(401)
      })
    }

    it('rejects a token with a changed payload', async () => {
      const [, value] = (await login(server, PASSWORD)).split('=')
      const [payload, signature] = value!.split('.')
      const data = JSON.parse(Buffer.from(payload!, 'base64url').toString())
      data.exp += 60 * 60 * 24 * 365
      const tampered = `${Buffer.from(JSON.stringify(data)).toString('base64url')}.${signature}`
      expect((await server.fetch('/api/data', { headers: { cookie: `app-lock=${tampered}` } })).status).toBe(401)
    })

    it('rejects a token with a changed signature', async () => {
      const [, value] = (await login(server, PASSWORD)).split('=')
      const [payload, signature] = value!.split('.')
      const flipped = signature!.startsWith('A') ? `B${signature!.slice(1)}` : `A${signature!.slice(1)}`
      expect((await server.fetch('/api/data', { headers: { cookie: `app-lock=${payload}.${flipped}` } })).status).toBe(401)
    })
  })

  describe('login', () => {
    it('accepts the right password and sets a safe cookie', async () => {
      const res = await server.fetch('/_app-lock/login', form({ password: PASSWORD, next: '/secret?x=1' }))
      expect(res.status).toBe(303)
      expect(res.headers.get('location')).toBe('/secret?x=1')
      const cookie = res.headers.get('set-cookie')!
      expect(cookie).toMatch(/^app-lock=[\w-]+\.[\w-]+;/)
      expect(cookie).toContain('HttpOnly')
      expect(cookie).toContain('SameSite=Lax')
      expect(cookie).toContain('Max-Age=604800')
      expect(cookie).not.toContain('Secure') // plain http in tests

      const pair = cookie.split(';')[0]!
      const page = await server.fetch('/secret', { headers: { ...HTML, cookie: pair } })
      expect(page.status).toBe(200)
      expect(await page.text()).toContain('secret page')
      expect(await (await server.fetch('/api/data', { headers: { cookie: pair } })).json()).toEqual({ secret: 'api-data' })
      expect(await (await server.fetch('/secret.txt', { headers: { cookie: pair } })).text()).toContain('static-secret')
    })

    for (const next of ['//evil.com', 'https://evil.com', '/\\evil.com', '\\\\evil.com', 'javascript:alert(1)', '/%0d%0aLocation:%20https://evil.com']) {
      it(`never redirects off-site (next=${next})`, async () => {
        const res = await server.fetch('/_app-lock/login', form({ password: PASSWORD, next }))
        expect(res.status).toBe(303)
        const location = res.headers.get('location')!
        expect(location.startsWith('/')).toBe(true)
        expect(location.startsWith('//')).toBe(false)
        expect(new URL(location, 'http://site.test').origin).toBe('http://site.test')
      })
    }

    it('handles an empty body without crashing', async () => {
      const res = await server.fetch('/_app-lock/login', { method: 'POST', headers: HTML })
      expect(res.status).toBe(400)
    })

    it('handles a malformed body without crashing', async () => {
      const res = await server.fetch('/_app-lock/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' })
      expect(res.status).toBeLessThan(500)
    })

    it('rejects a huge body', async () => {
      const res = await server.fetch('/_app-lock/login', form({ password: 'x'.repeat(20_000) }))
      expect(res.status).toBe(413)
    })
  })
})

describe('guess limit', () => {
  let server: TestServer
  beforeAll(async () => {
    server = await startServer({ APP_LOCK_PASSWORD: PASSWORD })
  })
  afterAll(() => server?.stop())

  it('shows the wrong-password message, then blocks after 5 failures', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await server.fetch('/_app-lock/login', form({ password: `wrong-${i}`, next: '/' }))
      expect(res.status).toBe(401)
      expect(await res.text()).toContain('role="alert"')
    }
    const blocked = await server.fetch('/_app-lock/login', form({ password: PASSWORD, next: '/' }))
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(blocked.headers.get('set-cookie')).toBeNull()
  })
})

describe('sessions', () => {
  it('logs everyone out when the password changes, without a rebuild', async () => {
    const first = await startServer({ APP_LOCK_PASSWORD: 'first-password' })
    const cookie = await login(first, 'first-password')
    expect((await first.fetch('/api/data', { headers: { cookie } })).status).toBe(200)
    await first.stop()

    const second = await startServer({ APP_LOCK_PASSWORD: 'second-password' })
    expect((await second.fetch('/api/data', { headers: { cookie } })).status).toBe(401)
    expect((await second.fetch('/_app-lock/login', form({ password: 'first-password' }))).status).toBe(401)
    expect(await login(second, 'second-password')).toBeTruthy()
    await second.stop()
  })

  it('keeps logins across restarts with the same password', async () => {
    const first = await startServer({ APP_LOCK_PASSWORD: PASSWORD })
    const cookie = await login(first, PASSWORD)
    await first.stop()
    const second = await startServer({ APP_LOCK_PASSWORD: PASSWORD })
    expect((await second.fetch('/api/data', { headers: { cookie } })).status).toBe(200)
    await second.stop()
  })

  it('rejects an expired cookie', async () => {
    const server = await startServer({ APP_LOCK_PASSWORD: PASSWORD, NUXT_APP_LOCK_COOKIE_MAX_AGE: '1' })
    const cookie = await login(server, PASSWORD)
    expect((await server.fetch('/api/data', { headers: { cookie } })).status).toBe(200)
    await new Promise(r => setTimeout(r, 2100))
    expect((await server.fetch('/api/data', { headers: { cookie } })).status).toBe(401)
    await server.stop()
  })

  it('accepts NUXT_APP_LOCK_PASSWORD as well', async () => {
    const server = await startServer({ NUXT_APP_LOCK_PASSWORD: PASSWORD })
    expect((await server.fetch('/api/data')).status).toBe(401)
    expect(await login(server, PASSWORD)).toBeTruthy()
    await server.stop()
  })
})

describe('app.baseURL', () => {
  it('serves the login form, cookie and redirects under the base path', async () => {
    const server = await startServer({ APP_LOCK_PASSWORD: PASSWORD, NUXT_APP_BASE_URL: '/app/' })
    try {
      const html = await (await server.fetch('/app/secret', { headers: HTML })).text()
      expect(html).toContain('action="/app/_app-lock/login"')
      expect(html).toContain('name="next" value="/app/secret"')

      const res = await server.fetch('/app/_app-lock/login', form({ password: PASSWORD, next: '/app/secret' }))
      expect(res.status).toBe(303)
      expect(res.headers.get('location')).toBe('/app/secret')
      expect(res.headers.get('set-cookie')).toContain('Path=/app/')

      const offsite = await server.fetch('/app/_app-lock/login', form({ password: PASSWORD, next: '//evil.com' }))
      expect(offsite.headers.get('location')).toBe('/app/')
      expect((await server.fetch('/app/api/public/ping')).status).toBe(200)
    }
    finally {
      await server.stop()
    }
  })
})
