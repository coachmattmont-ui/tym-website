import { codesMatch, createAttemptLimiter } from './access-code.js';

export const FUNNEL_COOKIE = 'tym_funnel';
export const FUNNEL_COOKIE_AGE = 60 * 60 * 24 * 30;

export const takeFunnelUnlockAttempt = createAttemptLimiter({ limit: 8, windowMs: 15 * 60 * 1000 });

// First match wins. FUNNEL_DASHBOARD_PIN is the dedicated secret.
// PREVIEW_PASSWORD and LAYOUT_BETA_PASSWORD are accepted if already set.
// YT_TEST_ACCESS_CODE is the existing Pages secret that can unlock immediately.
export const FUNNEL_PIN_ENV_PRIORITY = [
  'FUNNEL_DASHBOARD_PIN',
  'PREVIEW_PASSWORD',
  'LAYOUT_BETA_PASSWORD',
  'YT_TEST_ACCESS_CODE'
];

export function funnelPin(env) {
  const src = env || {};
  for (const name of FUNNEL_PIN_ENV_PRIORITY) {
    const value = typeof src[name] === 'string' ? src[name].trim() : '';
    if (value) return { name, value };
  }
  return { name: '', value: '' };
}

export function funnelPinConfigured(env) {
  return !!funnelPin(env).value;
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

export async function signFunnelCookie(secret, now = Date.now(), ageSec = FUNNEL_COOKIE_AGE) {
  const exp = Math.floor(now / 1000) + ageSec;
  const payload = String(exp);
  const sig = await hmacHex(secret, 'funnel.' + payload);
  return payload + '.' + sig;
}

export async function verifyFunnelCookie(secret, token, now = Date.now()) {
  if (!secret || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot < 1) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d{10,12}$/.test(payload) || !/^[a-f0-9]{64}$/.test(sig)) return false;
  const exp = Number(payload);
  if (!Number.isFinite(exp) || exp * 1000 <= now) return false;
  const expected = await hmacHex(secret, 'funnel.' + payload);
  return codesMatch(sig, expected);
}

export function funnelCookieHeader(token, request) {
  let secure = true;
  try {
    secure = new URL(request.url).protocol === 'https:';
  } catch (e) { secure = true; }
  return FUNNEL_COOKIE + '=' + token
    + '; Path=/; Max-Age=' + FUNNEL_COOKIE_AGE
    + '; HttpOnly; SameSite=Lax'
    + (secure ? '; Secure' : '');
}

export function readFunnelCookie(request) {
  return cookieValue(request && request.headers && request.headers.get('cookie'), FUNNEL_COOKIE);
}

export async function requestIsUnlocked(request, env, now = Date.now()) {
  const pin = funnelPin(env);
  if (!pin.value) return false;
  return verifyFunnelCookie(pin.value, readFunnelCookie(request), now);
}

export async function pinMatches(provided, env) {
  const pin = funnelPin(env);
  if (!pin.value) return false;
  const raw = typeof provided === 'string' ? provided : '';
  if (!raw || raw.length > 200) return false;
  return codesMatch(raw.trim(), pin.value);
}

export function clientIp(request) {
  return request.headers.get('cf-connecting-ip')
    || String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
}
