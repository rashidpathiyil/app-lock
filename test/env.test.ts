import { describe, expect, it } from 'vitest'
import { HTML, startServer } from './utils'

const PASSWORD = 'pw'

async function check(env: Record<string, string>) {
  const server = await startServer(env)
  try {
    const res = await server.fetch('/', { headers: HTML })
    return { status: res.status, robots: res.headers.get('x-robots-tag') }
  }
  finally {
    await server.stop()
  }
}

describe('which deployments are locked and hidden', () => {
  it('no password, unknown platform: open and indexable (a live site is never hidden by accident)', async () => {
    expect(await check({})).toEqual({ status: 200, robots: null })
  })

  it('password, unknown platform: locked', async () => {
    expect(await check({ APP_LOCK_PASSWORD: PASSWORD })).toEqual({ status: 401, robots: 'noindex, nofollow' })
  })

  it('preview without a password: open but hidden from search engines', async () => {
    expect(await check({ APP_LOCK_ENV: 'preview' })).toEqual({ status: 200, robots: 'noindex, nofollow' })
    expect(await check({ VERCEL_ENV: 'preview' })).toEqual({ status: 200, robots: 'noindex, nofollow' })
    expect(await check({ CONTEXT: 'deploy-preview' })).toEqual({ status: 200, robots: 'noindex, nofollow' })
  })

  it('protect: preview leaves production open and indexable', async () => {
    expect(await check({ APP_LOCK_PASSWORD: PASSWORD, NUXT_APP_LOCK_PROTECT: 'preview', APP_LOCK_ENV: 'production' }))
      .toEqual({ status: 200, robots: null })
    expect(await check({ APP_LOCK_PASSWORD: PASSWORD, NUXT_APP_LOCK_PROTECT: 'preview', VERCEL_ENV: 'production' }))
      .toEqual({ status: 200, robots: null })
  })

  it('protect: preview still locks previews and unknown platforms', async () => {
    expect((await check({ APP_LOCK_PASSWORD: PASSWORD, NUXT_APP_LOCK_PROTECT: 'preview', VERCEL_ENV: 'preview' })).status).toBe(401)
    expect((await check({ APP_LOCK_PASSWORD: PASSWORD, NUXT_APP_LOCK_PROTECT: 'preview' })).status).toBe(401)
  })

  it('APP_LOCK_ENV wins over the platform (e.g. a QC site that is a "production" Vercel project)', async () => {
    expect(await check({ APP_LOCK_PASSWORD: PASSWORD, NUXT_APP_LOCK_PROTECT: 'preview', VERCEL_ENV: 'production', APP_LOCK_ENV: 'staging' }))
      .toEqual({ status: 401, robots: 'noindex, nofollow' })
  })

  it('protect: all (the default) locks production too, like v1', async () => {
    expect((await check({ APP_LOCK_PASSWORD: PASSWORD, VERCEL_ENV: 'production' })).status).toBe(401)
  })

  it('noindex: false turns the header off', async () => {
    expect(await check({ APP_LOCK_ENV: 'preview', NUXT_APP_LOCK_NOINDEX: 'false' })).toEqual({ status: 200, robots: null })
  })
})
