// Signed login cookie: base64url(payload).base64url(HMAC-SHA256(payload)).
// Uses Web Crypto only, so it runs on Node, edge and worker runtimes alike.

const encoder = new TextEncoder()
const TOKEN_VERSION = 1

interface TokenPayload {
  v: number
  iat: number
  exp: number
}

let cachedKey: { id: string, key: Promise<CryptoKey> } | undefined

/**
 * The signing key is derived from the secret *and* the password,
 * so changing the password logs everyone out.
 */
function signingKey(secret: string, password: string): Promise<CryptoKey> {
  const id = `${secret}\0${password}`
  if (cachedKey?.id === id)
    return cachedKey.key
  const key = (async () => {
    const base = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveKey'])
    const info = await crypto.subtle.digest('SHA-256', encoder.encode(password))
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('app-lock/v2/cookie'), info },
      base,
      { name: 'HMAC', hash: 'SHA-256', length: 256 },
      false,
      ['sign', 'verify'],
    )
  })()
  cachedKey = { id, key }
  return key
}

export async function createToken(secret: string, password: string, maxAge: number, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000)
  const payload = toBase64Url(encoder.encode(JSON.stringify({ v: TOKEN_VERSION, iat, exp: iat + maxAge } satisfies TokenPayload)))
  const signature = await crypto.subtle.sign('HMAC', await signingKey(secret, password), encoder.encode(payload))
  return `${payload}.${toBase64Url(new Uint8Array(signature))}`
}

export async function verifyToken(token: string | undefined, secret: string, password: string, now = Date.now()): Promise<boolean> {
  if (!token || token.length > 512)
    return false
  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra !== undefined)
    return false

  const signatureBytes = fromBase64Url(signature)
  if (!signatureBytes)
    return false
  // crypto.subtle.verify compares in constant time.
  const valid = await crypto.subtle.verify('HMAC', await signingKey(secret, password), signatureBytes, encoder.encode(payload))
  if (!valid)
    return false

  try {
    const bytes = fromBase64Url(payload)
    const data = bytes && JSON.parse(new TextDecoder().decode(bytes)) as Partial<TokenPayload>
    return !!data && data.v === TOKEN_VERSION && typeof data.exp === 'number' && data.exp > Math.floor(now / 1000)
  }
  catch {
    return false
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes)
    binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | undefined {
  if (!/^[\w-]+$/.test(value))
    return undefined
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++)
      bytes[i] = binary.charCodeAt(i)
    return bytes
  }
  catch {
    return undefined
  }
}
