import { codesMatch, createAttemptLimiter } from './access-code.js';

export const DASHBOARD_COOKIE = 'tym_dash';
export const DASHBOARD_COOKIE_AGE = 60 * 60 * 24 * 30;
export const DASHBOARD_PIN_ENV = 'FUNNEL_DASHBOARD_PIN';

export const takeDashboardUnlockAttempt = createAttemptLimiter({ limit: 8, windowMs: 15 * 60 * 1000 });

export function dashboardPin(env) {
  const raw = env && typeof env[DASHBOARD_PIN_ENV] === 'string' ? env[DASHBOARD_PIN_ENV].trim() : '';
  return /^\d{4}$/.test(raw) ? raw : '';
}

export function dashboardPinConfigured(env) {
  return !!dashboardPin(env);
}

function cookieValue(header, name) {
  const raw = String(header || '');
  const parts = raw.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) return part.slice(idx + 1).trim();
  }
  return '';
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(message)));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function signDashboardCookie(secret, now = Date.now(), ageSec = DASHBOARD_COOKIE_AGE) {
  const exp = Math.floor(now / 1000) + ageSec;
  const payload = String(exp);
  const sig = await hmacHex(secret, 'dash.' + payload);
  return payload + '.' + sig;
}

export async function verifyDashboardCookie(secret, token, now = Date.now()) {
  if (!secret || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot < 1) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d{10,12}$/.test(payload) || !/^[a-f0-9]{64}$/.test(sig)) return false;
  const exp = Number(payload);
  if (!Number.isFinite(exp) || exp * 1000 <= now) return false;
  const expected = await hmacHex(secret, 'dash.' + payload);
  return codesMatch(sig, expected);
}

export function dashboardCookieHeader(token, request) {
  let secure = true;
  try {
    secure = new URL(request.url).protocol === 'https:';
  } catch (e) { secure = true; }
  return DASHBOARD_COOKIE + '=' + token
    + '; Path=/; Max-Age=' + DASHBOARD_COOKIE_AGE
    + '; HttpOnly; SameSite=Lax'
    + (secure ? '; Secure' : '');
}

export function readDashboardCookie(request) {
  return cookieValue(request && request.headers && request.headers.get('cookie'), DASHBOARD_COOKIE);
}

export async function requestIsUnlocked(request, env, now = Date.now()) {
  const pin = dashboardPin(env);
  if (!pin) return false;
  return verifyDashboardCookie(pin, readDashboardCookie(request), now);
}

export async function pinMatches(provided, env) {
  const pin = dashboardPin(env);
  if (!pin) return false;
  const raw = typeof provided === 'string' ? provided.trim() : '';
  if (!/^\d{4}$/.test(raw)) return false;
  return codesMatch(raw, pin);
}

export function clientIp(request) {
  return request.headers.get('cf-connecting-ip')
    || String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
}

export function privateHeaders(extra) {
  const headers = new Headers({
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow'
  });
  if (extra) {
    for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  }
  return headers;
}
