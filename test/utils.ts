import { type ChildProcess, spawn } from 'node:child_process'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'

export const fixtureDir = fileURLToPath(new URL('./fixtures/basic', import.meta.url))

const PLATFORM_VARS = ['VERCEL', 'VERCEL_ENV', 'NETLIFY', 'CONTEXT', 'APP_LOCK_PASSWORD', 'APP_LOCK_SECRET', 'APP_LOCK_ENV', 'NUXT_APP_LOCK_PASSWORD']

export interface TestServer {
  url: string
  port: number
  fetch: (path: string, init?: RequestInit) => Promise<Response>
  raw: (path: string, headers?: Record<string, string>) => Promise<{ status: number, headers: Record<string, string | string[] | undefined>, body: string }>
  stop: () => Promise<void>
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
}

export async function startServer(env: Record<string, string> = {}): Promise<TestServer> {
  const port = await freePort()
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !PLATFORM_VARS.includes(key) && !key.startsWith('NUXT_')))
  const child: ChildProcess = spawn(process.execPath, [`${fixtureDir}/.output/server/index.mjs`], {
    env: { ...cleanEnv, NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const collect = (chunk: Buffer) => {
    output += chunk
  }
  child.stdout?.on('data', collect)
  child.stderr?.on('data', collect)

  const url = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 15_000
  while (true) {
    try {
      await fetch(`${url}/__ping__`, { redirect: 'manual' })
      break
    }
    catch {
      if (Date.now() > deadline || child.exitCode !== null)
        throw new Error(`Server did not start:\n${output}`)
      await new Promise(r => setTimeout(r, 100))
    }
  }

  return {
    url,
    port,
    fetch: (path, init) => fetch(`${url}${path}`, { redirect: 'manual', ...init }),
    raw: (path, headers = {}) => new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, method: 'GET', headers }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, body }))
      })
      req.on('error', reject)
      req.end()
    }),
    stop: () => new Promise((resolve) => {
      if (child.exitCode !== null)
        return resolve()
      child.once('exit', () => resolve())
      child.kill('SIGTERM')
    }),
  }
}

export const HTML = { accept: 'text/html,application/xhtml+xml' }

export function form(fields: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...HTML },
    body: new URLSearchParams(fields).toString(),
  }
}

/** Logs in and returns the `name=value` cookie pair. */
export async function login(server: TestServer, password: string): Promise<string> {
  const res = await server.fetch('/_app-lock/login', form({ password, next: '/' }))
  const cookie = res.headers.get('set-cookie')
  if (res.status !== 303 || !cookie)
    throw new Error(`Login failed with ${res.status}`)
  return cookie.split(';')[0]!
}
