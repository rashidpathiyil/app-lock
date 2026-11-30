# Upgrading from v1 to v2

For most projects, upgrading needs **no config changes**. Check the list at the end before deploying.

```bash
npm install app-lock@^2
```

- The module name, `appLock` config key and `APP_LOCK_PASSWORD` variable are unchanged.
- With a password set, every deployment is locked, exactly like v1. Without one, the site is open.
- No new variables are required.

## What changes for visitors

- The browser pop-up is replaced by a login page. It appears on every locked URL, including direct links that showed a 404 in v1.
- Everyone has to log in once after upgrading. The old `isUnlocked` cookie is ignored and can be deleted.
- A login lasts 7 days by default (`cookie.maxAge`).

## What changes behind the scenes

| v1 | v2 |
|---|---|
| Checked in the browser, after the page loaded | Checked on the server before anything is sent |
| `isUnlocked=true` cookie anyone could set | Signed, `HttpOnly` cookie that can't be faked |
| `/api` routes and `public/` files stayed open | `/api` routes are locked; `public/` files are locked on the Node server (see README → Limitations for CDNs) |
| Unlimited password guesses | 5 wrong passwords per minute per visitor |
| No search-engine protection | `X-Robots-Tag: noindex` on previews and locked sites |
| `/api/app-lock/is-locked` and `/api/app-lock/validate` | Removed. Login is a form post to `/_app-lock/login` |

## Things to check

- **Calling the old endpoints.** If your own code called `/api/app-lock/is-locked` or `/api/app-lock/validate`, remove those calls.
- **Plain `$fetch` to your own API during server rendering.** On the server, `$fetch('/api/...')` doesn't send the visitor's cookie, so on a locked site it now gets a `401`. (In v1 `/api` was open, so this worked.) Use `useFetch('/api/...')`, `useRequestFetch()` inside `useAsyncData`, or `event.$fetch` in server routes. All of these pass the login cookie along. Calls made in the browser are not affected.
- **Webhooks and health checks.** Services that call your locked site without a browser (payment webhooks, uptime checks) now get a `401`. Add their paths to `exclude`.
- **Staging projects on Vercel.** If staging is its own Vercel project and you use `protect: 'preview'`, set `APP_LOCK_ENV=preview` there.
- **Requirements.** Node 20.19+ and Nuxt 3.21+ or Nuxt 4.
