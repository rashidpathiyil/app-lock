# App Lock for Nuxt

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![License][license-src]][license-href]
[![Nuxt][nuxt-src]][nuxt-href]

Password-protect your Nuxt preview, staging and QC sites, and keep them out of search engines.

- **Server-side lock.** Every page, API route, payload and server route is checked on the server. Nothing loads until the visitor enters the password.
- **Signed login cookie.** The cookie can't be faked or edited, and changing the password logs everyone out.
- **A real login page.** Self-contained, accessible, works without JavaScript, and replaces the browser `prompt()` used in v1.
- **Guess limit.** After 5 wrong passwords a visitor has to wait a minute.
- **Hidden from search engines.** Preview and development deployments send `X-Robots-Tag: noindex, nofollow`, even without a password.
- **Knows production from previews.** Detects Vercel and Netlify automatically, or set `APP_LOCK_ENV` yourself.

Works with Nuxt 3.21+ and Nuxt 4.

- [✨ Release Notes](/CHANGELOG.md)
- [⬆️ Upgrading from v1](/MIGRATION.md)

## Quick setup

```bash
npx nuxi module add app-lock
```

Then set a password wherever the site is deployed:

```env
APP_LOCK_PASSWORD=your-password
```

The lock turns on whenever `APP_LOCK_PASSWORD` (or `NUXT_APP_LOCK_PASSWORD`) is set. The password is read when each request comes in, so you can change it without rebuilding.

## Environment variables

| Variable | Purpose |
|---|---|
| `APP_LOCK_PASSWORD` | Turns the lock on. `NUXT_APP_LOCK_PASSWORD` works too. |
| `APP_LOCK_SECRET` | Optional. Key used to sign the login cookie. If unset, a random key is generated at build time, which is safe but logs everyone out on each deploy. |
| `APP_LOCK_ENV` | Optional. `production`, `preview` or `development`. Overrides automatic detection. Any other value (`staging`, `qa`, ...) counts as `preview`. |

## Options

```ts
export default defineNuxtConfig({
  modules: ['app-lock'],
  appLock: {
    // 'all': lock every deployment that has a password (default, same as v1).
    // 'preview': never lock production, even if a password is set.
    protect: 'all',
    // Send X-Robots-Tag: noindex on preview/development deployments and whenever the lock is on.
    noindex: true,
    // Paths that skip the lock. `*` matches one segment, `**` matches any number.
    exclude: ['/api/webhooks/**'],
    cookie: {
      name: 'app-lock',
      maxAge: 60 * 60 * 24 * 7, // 7 days
    },
    // Wrong passwords allowed per visitor per window (seconds), or false.
    rateLimit: { max: 5, window: 60 },
    // Trust X-Forwarded-* headers from your own proxy. Not needed on Vercel or Netlify.
    trustProxy: false,
    loginPage: {
      title: 'Password required',
      description: 'This site is private. Enter the password to continue.',
      logo: './public/logo.svg', // embedded into the page; a data: URI also works
      accentColor: '#00DC82',
    },
  },
})
```

All options except `enabled` can also be set at runtime with a `NUXT_APP_LOCK_*` variable, e.g. `NUXT_APP_LOCK_PROTECT=preview`.

## How deployments are detected

In order of priority:

1. `APP_LOCK_ENV`
2. `VERCEL_ENV` (Vercel)
3. `CONTEXT` (Netlify, when available at runtime)
4. `nuxt dev` → `development`
5. Otherwise `unknown`

| | No password | Password set |
|---|---|---|
| **production** | open, indexable | locked (`protect: 'all'`) or open (`protect: 'preview'`) |
| **preview / development** | open, `noindex` | locked, `noindex` |
| **unknown** | open, indexable | locked, `noindex` |

An unknown deployment with a password stays locked, so a misconfigured preview never opens by accident. An unknown deployment without a password is never hidden from search engines, so a live site is never de-indexed by accident.

> **Tip:** if a staging site is its own Vercel project, Vercel reports it as `production`. Set `APP_LOCK_ENV=preview` on that project.

## Limitations

- **Files on a CDN.** On Vercel, Netlify and similar hosts, files in `public/` and `/_nuxt/` are served by the CDN before your server runs, so they can't be locked. Pages, data and API routes are always locked. On the Node server (`node .output/server/index.mjs`) those files are locked too.
- **Static and cached pages.** Prerendered routes, `nuxt generate` output and routes with `isr` / `swr` / `cache` rules can be served without reaching the lock. The module warns about these at build time.
- **Server-side `$fetch` to your own API.** During server rendering, plain `$fetch('/api/...')` doesn't send the visitor's cookie and gets a `401` on a locked site. Use `useFetch`, `useRequestFetch()` or `event.$fetch`, which forward it.
- **Guess limit on serverless.** Counts are kept per server instance, so on serverless platforms the limit slows guessing but is not exact.
- This module is meant for preview, staging and QC sites. It is not a replacement for real user authentication.

## Contribution

<details>
  <summary>Local development</summary>

  ```bash
  # Install dependencies
  pnpm install

  # Generate type stubs
  pnpm dev:prepare

  # Develop with the playground
  pnpm dev

  # Run ESLint and type checks
  pnpm lint
  pnpm test:types

  # Run tests (builds a fixture app and tests it over HTTP)
  pnpm test
  ```

</details>

<!-- Badges -->
[npm-version-src]: https://img.shields.io/npm/v/app-lock/latest.svg?style=flat&colorA=020420&colorB=00DC82
[npm-version-href]: https://npmjs.com/package/app-lock

[npm-downloads-src]: https://img.shields.io/npm/dm/app-lock.svg?style=flat&colorA=020420&colorB=00DC82
[npm-downloads-href]: https://npmjs.com/package/app-lock

[license-src]: https://img.shields.io/npm/l/app-lock.svg?style=flat&colorA=020420&colorB=00DC82
[license-href]: https://npmjs.com/package/app-lock

[nuxt-src]: https://img.shields.io/badge/Nuxt-020420?logo=nuxt.js
[nuxt-href]: https://nuxt.com
