import { describe, expect, it } from 'vitest'
import { passwordMatches } from '../src/runtime/server/lib/password'
import { clearFailures, clientKey, recordFailure, retryAfter } from '../src/runtime/server/lib/rate-limit'
import { createToken, verifyToken } from '../src/runtime/server/lib/token'

describe('token', () => {
  it('round-trips and rejects the wrong secret, password or time', async () => {
    const now = Date.now()
    const token = await createToken('secret', 'pw', 60, now)
    expect(await verifyToken(token, 'secret', 'pw', now)).toBe(true)
    expect(await verifyToken(token, 'other', 'pw', now)).toBe(false)
    expect(await verifyToken(token, 'secret', 'other', now)).toBe(false)
    expect(await verifyToken(token, 'secret', 'pw', now + 61_000)).toBe(false)
  })

  it('rejects junk', async () => {
    for (const junk of [undefined, '', 'a', 'a.b', 'a.b.c', '!!!.???', 'x'.repeat(600)])
      expect(await verifyToken(junk, 'secret', 'pw')).toBe(false)
  })
})

describe('password', () => {
  it('matches only the exact password', async () => {
    expect(await passwordMatches('pw', 'pw')).toBe(true)
    expect(await passwordMatches('pw ', 'pw')).toBe(false)
    expect(await passwordMatches('', 'pw')).toBe(false)
    expect(await passwordMatches('PW', 'pw')).toBe(false)
  })
})

describe('rate limit', () => {
  const options = { max: 3, window: 60 }

  it('blocks after max failures and resets after the window', () => {
    const now = 1_000_000
    for (let i = 0; i < 3; i++) {
      expect(retryAfter('a', options, now)).toBe(0)
      recordFailure('a', options, now)
    }
    expect(retryAfter('a', options, now)).toBe(60)
    expect(retryAfter('a', options, now + 61_000)).toBe(0)
  })

  it('clears on success', () => {
    for (let i = 0; i < 3; i++)
      recordFailure('b', options)
    clearFailures('b')
    expect(retryAfter('b', options)).toBe(0)
  })

  it('groups IPv6 addresses by /64', () => {
    expect(clientKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64')
    expect(clientKey('2001:db8:1:2:bbbb:cccc:dddd:eeee')).toBe('2001:db8:1:2::/64')
    expect(clientKey('::ffff:10.0.0.1')).toBe('10.0.0.1')
    expect(clientKey('10.0.0.1')).toBe('10.0.0.1')
    expect(clientKey(undefined)).toBe('unknown')
  })
})
