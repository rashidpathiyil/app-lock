import type { H3Event } from 'h3'
import { setResponseHeader, setResponseStatus } from 'h3'
import type { AppLockSettings } from './config'
import { loginPath } from './state'

export interface LoginPageOptions {
  status: number
  next: string
  error?: string
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ESCAPES[char]!)
}

/** Sends the self-contained login page. It loads nothing from the locked site. */
export function sendLoginPage(event: H3Event, settings: AppLockSettings, options: LoginPageOptions): string {
  setResponseStatus(event, options.status)
  setResponseHeader(event, 'Content-Type', 'text/html; charset=utf-8')
  setResponseHeader(event, 'Cache-Control', 'no-store, private')
  setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
  setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
  setResponseHeader(event, 'Content-Security-Policy', 'default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; form-action \'self\'; frame-ancestors \'none\'; base-uri \'none\'')
  return renderLoginPage(settings, options)
}

export function renderLoginPage(settings: AppLockSettings, options: LoginPageOptions): string {
  const { title, description, logo } = settings.loginPage
  const accent = /^#[\da-f]{3,8}$/i.test(settings.loginPage.accentColor) ? settings.loginPage.accentColor : '#00DC82'
  const error = options.error
    ? `<p class="error" role="alert" id="error">${escapeHtml(options.error)}</p>`
    : ''
  const logoTag = logo && logo.startsWith('data:image/')
    ? `<img class="logo" src="${escapeHtml(logo)}" alt="">`
    : ''

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;--accent:${accent};--bg:#f6f7f9;--card:#fff;--text:#14171c;--muted:#5b6270;--border:#d7dbe2;--error:#b42318}
@media (prefers-color-scheme:dark){:root{--bg:#0d1014;--card:#171b21;--text:#eef0f3;--muted:#a3abb8;--border:#2c323b;--error:#ff8a80}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{width:100%;max-width:380px;background:var(--card);border:1px solid var(--border);border-radius:12px;padding:32px}
.logo{display:block;max-height:48px;max-width:160px;margin:0 0 24px}
h1{font-size:1.375rem;line-height:1.3;margin:0 0 8px}
p{margin:0 0 24px;color:var(--muted)}
label{display:block;font-weight:600;margin:0 0 6px}
input{width:100%;font:inherit;padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:transparent;color:inherit}
input:focus-visible,button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
button{width:100%;margin-top:16px;font:inherit;font-weight:600;padding:10px 12px;border:0;border-radius:8px;background:var(--accent);color:#06130c;cursor:pointer}
.error{color:var(--error);margin:12px 0 0;font-weight:500}
</style>
</head>
<body>
<main>
${logoTag}
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(description)}</p>
<form method="post" action="${escapeHtml(loginPath(settings))}">
<input type="hidden" name="next" value="${escapeHtml(options.next)}">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus${options.error ? ' aria-invalid="true" aria-describedby="error"' : ''}>
${error}
<button type="submit">Continue</button>
</form>
</main>
</body>
</html>
`
}
