import { dashboardPinConfigured, privateHeaders, requestIsUnlocked } from './dashboard-auth.js';

const PROTECTED_PREFIXES = ['/content', '/funnels', '/funnels-m9k4x7'];

export function normalizePath(pathname) {
  const raw = String(pathname || '/');
  if (raw.length > 1 && raw.endsWith('/')) return raw.slice(0, -1);
  return raw || '/';
}

export function isProtectedDashboardPath(pathname) {
  const path = normalizePath(pathname);
  if (path === '/api/funnel-stats') return true;
  return PROTECTED_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/'));
}

export function isDashboardDataPath(pathname) {
  const path = normalizePath(pathname);
  if (path === '/api/funnel-stats') return true;
  if (path.endsWith('.json')) return true;
  return false;
}

export function dashboardLockHtml(configured) {
  const message = configured
    ? 'Enter the 4-digit PIN to open the internal dashboards.'
    : 'This dashboard is locked until FUNNEL_DASHBOARD_PIN is set to a 4-digit PIN.';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>Private dashboard</title>
<link rel="icon" href="/favicon.ico" sizes="any">
<style>
  :root {
    --bg: #f5f5f7;
    --card: #ffffff;
    --ink: #1d1d1f;
    --muted: #6e6e73;
    --line: rgba(0,0,0,.08);
    --blue: #0071e3;
    --shadow: 0 1px 2px rgba(0,0,0,.04), 0 10px 30px rgba(0,0,0,.04);
  }
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    min-height: 100vh;
    background: var(--bg);
    color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Inter, sans-serif;
    font-size: 16px;
    line-height: 1.4;
    letter-spacing: -0.01em;
  }
  button, input { font: inherit; }
  .lock {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px 16px;
  }
  form {
    width: min(380px, 100%);
    background: var(--card);
    border-radius: 22px;
    box-shadow: var(--shadow);
    padding: 28px 22px 24px;
    text-align: center;
  }
  .eyebrow {
    margin: 0 0 8px;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  h1 { margin: 0 0 8px; font-size: 28px; letter-spacing: -0.03em; }
  .lead { margin: 0 0 18px; color: var(--muted); font-size: 15px; }
  .bad { color: #b42318; min-height: 1.2em; margin: 0 0 12px; font-size: 14px; }
  input {
    width: 100%;
    border: 0;
    background: #f5f5f7;
    border-radius: 14px;
    padding: 16px 14px;
    margin-bottom: 12px;
    text-align: center;
    font-size: 28px;
    letter-spacing: 0.42em;
    font-variant-numeric: tabular-nums;
  }
  input:focus { outline: 2px solid rgba(0,113,227,.35); }
  button {
    width: 100%;
    border: 0;
    background: var(--blue);
    color: #fff;
    border-radius: 14px;
    padding: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  button:disabled { opacity: .55; cursor: default; }
</style>
</head>
<body>
  <section class="lock">
    <form id="unlock-form" autocomplete="off">
      <p class="eyebrow">Tym internal</p>
      <h1>Enter PIN</h1>
      <p class="lead">${message}</p>
      <p class="bad" id="lock-error" role="alert"></p>
      <input id="pin" name="pin" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="one-time-code" aria-label="4-digit PIN" ${configured ? 'autofocus' : 'disabled'}>
      <button type="submit" ${configured ? '' : 'disabled'}>Unlock</button>
    </form>
  </section>
<script>
(function () {
  var form = document.getElementById('unlock-form');
  var pin = document.getElementById('pin');
  var errorEl = document.getElementById('lock-error');
  var button = form.querySelector('button');
  var busy = false;

  function digitsOnly(value) {
    return String(value || '').replace(/\\D/g, '').slice(0, 4);
  }

  async function unlock() {
    if (busy || pin.disabled) return;
    var value = digitsOnly(pin.value);
    pin.value = value;
    if (value.length !== 4) {
      errorEl.textContent = 'Enter the 4-digit PIN.';
      pin.focus();
      return;
    }
    busy = true;
    button.disabled = true;
    errorEl.textContent = '';
    try {
      var res = await fetch('/api/dashboard-unlock', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pin: value })
      });
      var data = {};
      try { data = await res.json(); } catch (e) { data = {}; }
      if (!res.ok) {
        errorEl.textContent = data.message || 'That PIN does not match.';
        pin.value = '';
        pin.focus();
        busy = false;
        button.disabled = false;
        return;
      }
      location.reload();
    } catch (e) {
      errorEl.textContent = 'Could not unlock.';
      busy = false;
      button.disabled = false;
    }
  }

  pin.addEventListener('input', function () {
    pin.value = digitsOnly(pin.value);
    if (pin.value.length === 4) unlock();
  });
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    unlock();
  });
})();
</script>
</body>
</html>`;
}

export function lockedDashboardResponse(request, env) {
  const url = new URL(request.url);
  const configured = dashboardPinConfigured(env);
  if (isDashboardDataPath(url.pathname)) {
    return new Response(JSON.stringify({
      error: configured ? 'locked' : 'pin_not_configured',
      unlocked: false,
      message: configured
        ? 'Unlock the dashboard with the 4-digit PIN.'
        : 'Set FUNNEL_DASHBOARD_PIN to a 4-digit PIN to unlock this dashboard.'
    }), {
      status: configured ? 401 : 503,
      headers: privateHeaders({ 'content-type': 'application/json; charset=utf-8' })
    });
  }
  return new Response(dashboardLockHtml(configured), {
    status: 200,
    headers: privateHeaders({ 'content-type': 'text/html; charset=utf-8' })
  });
}

export async function gateDashboardRequest(request, env, next, now = Date.now()) {
  const url = new URL(request.url);
  if (!isProtectedDashboardPath(url.pathname)) return next();
  if (await requestIsUnlocked(request, env, now)) return next();
  return lockedDashboardResponse(request, env);
}
