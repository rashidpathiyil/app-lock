// In-memory limit on wrong passwords, per visitor.
// Counts live in each server instance, so on serverless platforms this is
// best effort: it stops fast guessing, not a distributed attack.

interface Entry {
  failures: number
  resetAt: number
}

const MAX_ENTRIES = 10_000
const entries = new Map<string, Entry>()

export interface RateLimitOptions {
  max: number
  window: number
}

/** Seconds until the visitor may try again, or 0 if they may try now. */
export function retryAfter(key: string, options: RateLimitOptions, now = Date.now()): number {
  const entry = entries.get(key)
  if (!entry)
    return 0
  if (entry.resetAt <= now) {
    entries.delete(key)
    return 0
  }
  return entry.failures >= options.max ? Math.ceil((entry.resetAt - now) / 1000) : 0
}

export function recordFailure(key: string, options: RateLimitOptions, now = Date.now()): void {
  const entry = entries.get(key)
  if (entry && entry.resetAt > now) {
    entry.failures++
    return
  }
  if (entries.size >= MAX_ENTRIES)
    prune(now)
  entries.set(key, { failures: 1, resetAt: now + options.window * 1000 })
}

export function clearFailures(key: string): void {
  entries.delete(key)
}

/** Drop expired entries; if still full, drop the oldest so memory stays bounded. */
function prune(now: number): void {
  for (const [key, entry] of entries) {
    if (entry.resetAt <= now)
      entries.delete(key)
  }
  for (const key of entries.keys()) {
    if (entries.size < MAX_ENTRIES)
      break
    entries.delete(key)
  }
}

/**
 * Groups IPv6 addresses by their /64 prefix, since one visitor
 * usually controls a whole /64 and could otherwise rotate addresses.
 */
export function clientKey(ip: string | undefined): string {
  if (!ip)
    return 'unknown'
  const address = ip.trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  if (!address.includes(':') || /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(address))
    return address.replace(/^::ffff:/i, '')
  const [head = '', tail = ''] = address.split('::')
  const headParts = head ? head.split(':') : []
  const tailParts = tail ? tail.split(':') : []
  const missing = Math.max(0, 8 - headParts.length - tailParts.length)
  const parts = [...headParts, ...Array.from({ length: missing }, () => '0'), ...tailParts]
  return `${parts.slice(0, 4).map(p => p.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`
}
