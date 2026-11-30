const encoder = new TextEncoder()

let compareKey: Promise<CryptoKey> | undefined

/**
 * Constant-time password check.
 * Both values are run through HMAC with a random per-process key, and
 * crypto.subtle.verify compares the results, so timing reveals nothing about
 * the password's content or length.
 */
export async function passwordMatches(input: string, expected: string): Promise<boolean> {
  compareKey ||= crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']) as Promise<CryptoKey>
  const key = await compareKey
  const expectedMac = await crypto.subtle.sign('HMAC', key, encoder.encode(expected))
  return crypto.subtle.verify('HMAC', key, expectedMac, encoder.encode(input))
}
