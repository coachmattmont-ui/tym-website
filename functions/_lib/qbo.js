// QuickBooks Online invoice payments → Slack #tym_sales.
// Tokens live only in the QBO_KV binding. Never log them.

import { json } from './http.js';
import { tokensMatch } from './kit-lead.js';
import { slackEscape } from './notify.js';

const TIMEOUT_MS = 4000;
const STATE_TTL_SECONDS = 10 * 60;
const POSTED_TTL_SECONDS = 90 * 24 * 60 * 60;
const ACCESS_SKEW_MS = 60 * 1000;
const REDIRECT_URI = 'https://tymhomes.com/api/qbo-callback';
const AUTHORIZE_URL = 'https://appcenter.intuit.com/connect/oauth2';
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const API_ORIGIN = 'https://quickbooks.api.intuit.com';
const MINOR_VERSION = '75';
const CONNECTION_KEY = 'qbo:connection';
const DEFAULT_MIN_AMOUNT = 100;

function plain(value, max) {
  if (value == null || typeof value === 'object') return '';
  return String(value).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function httpsUrl(raw) {
  try {
    const url = new URL(String(raw || '').trim());
    return url.protocol === 'https:' ? url.toString() : '';
  } catch (e) {
    return '';
  }
}

function isKv(value) {
  return !!value && typeof value.get === 'function' && typeof value.put === 'function';
}

function html(status, message) {
  const body = '<!DOCTYPE html><meta charset="utf-8"><title>' + message + '</title><p>' + message + '</p>';
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store'
    }
  });
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function basicAuth(id, secret) {
  return 'Basic ' + bytesToBase64(new TextEncoder().encode(id + ':' + secret));
}

function randomState() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function timedFetch(fetchImpl, url, init) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
  try {
    return await fetchImpl(url, { ...init, ...(controller ? { signal: controller.signal } : {}) });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function minAmount(env) {
  const raw = env && env.QBO_MIN_AMOUNT;
  if (raw == null || String(raw).trim() === '') return DEFAULT_MIN_AMOUNT;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_MIN_AMOUNT;
  return n;
}

export function formatUsd(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '$0.00';
  const rounded = Math.round(n * 100) / 100;
  return '$' + rounded.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Names that are email addresses stay out of Slack. Addresses are never read.
function publicName(value) {
  const name = plain(value, 120);
  if (!name || name.includes('@')) return '';
  return name;
}

export function paymentMessage(payment) {
  const lines = [':moneybag: Invoice paid'];
  const customer = publicName(payment && payment.customer);
  if (customer) lines.push('Customer: ' + slackEscape(customer));
  lines.push('Amount: ' + formatUsd(payment && payment.amount));
  const invoices = Array.isArray(payment && payment.invoices) ? payment.invoices.map(n => plain(n, 40)).filter(Boolean) : [];
  if (invoices.length) lines.push('Invoice: ' + invoices.map(slackEscape).join(', '));
  const date = plain(payment && payment.date, 40);
  if (date) lines.push('Date: ' + slackEscape(date));
  const method = plain(payment && payment.method, 80);
  if (method) lines.push('Method: ' + slackEscape(method));
  return lines.join('\n');
}

export function belowMinimum(amount, minimum) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return true;
  return n < minimum;
}

export async function verifyQboSignature(rawBody, header, verifier) {
  const expected = String(verifier ?? '').trim();
  const provided = String(header ?? '').trim();
  if (!expected || !provided) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(expected),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(rawBody ?? '')));
  const computed = bytesToBase64(new Uint8Array(mac));
  return tokensMatch(provided, computed);
}

export function paymentEvents(body) {
  const notes = body && Array.isArray(body.eventNotifications) ? body.eventNotifications : [];
  const out = [];
  for (const note of notes) {
    const entities = note && note.dataChangeEvent && Array.isArray(note.dataChangeEvent.entities)
      ? note.dataChangeEvent.entities
      : [];
    for (const entity of entities) {
      if (!entity || entity.name !== 'Payment') continue;
      if (entity.operation !== 'Create' && entity.operation !== 'Update') continue;
      if (entity.id == null || String(entity.id).trim() === '') continue;
      out.push({
        realmId: note.realmId == null ? '' : String(note.realmId),
        id: String(entity.id).trim(),
        operation: entity.operation
      });
    }
  }
  return out.slice(0, 100);
}

function invoiceIds(payment) {
  const ids = [];
  const lines = payment && Array.isArray(payment.Line) ? payment.Line : [];
  for (const line of lines) {
    const linked = line && Array.isArray(line.LinkedTxn) ? line.LinkedTxn : [];
    for (const txn of linked) {
      if (!txn || String(txn.TxnType) !== 'Invoice' || txn.TxnId == null) continue;
      const id = String(txn.TxnId).trim();
      if (id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids.slice(0, 10);
}

function qboUrl(realmId, path) {
  return API_ORIGIN + '/v3/company/' + encodeURIComponent(realmId) + path + '?minorversion=' + MINOR_VERSION;
}

async function qboGet(conn, path, fetchImpl) {
  const res = await timedFetch(fetchImpl, qboUrl(conn.realmId, path), {
    headers: {
      authorization: 'Bearer ' + conn.access_token,
      accept: 'application/json'
    }
  });
  if (!res || !res.ok) return null;
  try { return await res.json(); } catch (e) { return null; }
}

async function requestToken(env, params, fetchImpl) {
  const id = String((env && env.QBO_CLIENT_ID) || '').trim();
  const secret = String((env && env.QBO_CLIENT_SECRET) || '').trim();
  if (!id || !secret) return null;
  try {
    const res = await timedFetch(fetchImpl, TOKEN_URL, {
      method: 'POST',
      headers: {
        authorization: basicAuth(id, secret),
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams(params).toString()
    });
    if (!res || !res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

function connectionRecord(tokens, realmId, now, previousRefresh) {
  const refresh = tokens && tokens.refresh_token ? String(tokens.refresh_token) : String(previousRefresh || '');
  const access = tokens && tokens.access_token ? String(tokens.access_token) : '';
  if (!refresh || !access) return null;
  const expiresIn = Number(tokens.expires_in);
  return {
    refresh_token: refresh,
    access_token: access,
    access_expires_at: now + (expiresIn > 0 ? expiresIn : 3600) * 1000,
    realmId: String(realmId)
  };
}

// Intuit rotates refresh tokens. The new refresh_token is written before any
// other QuickBooks call, and it replaces the previous one whenever Intuit sends one.
async function ensureAccess(env, kv, fetchImpl, now) {
  const current = await kv.get(CONNECTION_KEY, 'json');
  if (!current || !current.refresh_token || !current.realmId) return null;
  if (current.access_token && Number(current.access_expires_at) > now + ACCESS_SKEW_MS) return current;
  const refreshed = await requestToken(env, {
    grant_type: 'refresh_token',
    refresh_token: String(current.refresh_token)
  }, fetchImpl);
  if (!refreshed || !refreshed.access_token) {
    console.warn('QBO token refresh failed');
    return null;
  }
  const next = connectionRecord(refreshed, current.realmId, now, current.refresh_token);
  if (!next) {
    console.warn('QBO token refresh failed');
    return null;
  }
  try {
    await kv.put(CONNECTION_KEY, JSON.stringify(next));
  } catch (e) {
    console.warn('QBO token save failed');
  }
  return next;
}

async function customerName(conn, payment, fetchImpl) {
  const ref = payment && payment.CustomerRef;
  const named = publicName(ref && ref.name);
  if (named) return named;
  const id = ref && ref.value != null ? String(ref.value).trim() : '';
  if (!id) return '';
  const body = await qboGet(conn, '/customer/' + encodeURIComponent(id), fetchImpl);
  const customer = body && (body.Customer || body);
  return publicName(customer && customer.DisplayName);
}

async function invoiceNumbers(conn, payment, fetchImpl) {
  const numbers = [];
  for (const id of invoiceIds(payment)) {
    const body = await qboGet(conn, '/invoice/' + encodeURIComponent(id), fetchImpl);
    const invoice = body && (body.Invoice || body);
    const number = plain(invoice && invoice.DocNumber, 40);
    if (number) numbers.push(number);
  }
  return numbers;
}

async function postToSales(env, text, fetchImpl) {
  const url = httpsUrl(env && env.SLACK_SALES_WEBHOOK_URL);
  if (!url) {
    console.warn('SLACK_SALES_WEBHOOK_URL is not set; QuickBooks payment was not posted');
    return false;
  }
  try {
    const res = await timedFetch(fetchImpl, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text })
    });
    if (res && res.ok) return true;
  } catch (e) {
    // Caller decides whether a later Update may try again.
  }
  console.warn('QBO Slack post failed');
  return false;
}

export async function handlePaymentEvent(env, event, fetchImpl = fetch, now = Date.now()) {
  if (!event || (event.operation !== 'Create' && event.operation !== 'Update')) return { posted: false, reason: 'ignored' };
  const kv = env && env.QBO_KV;
  if (!isKv(kv)) {
    console.warn('QBO_KV is not bound');
    return { posted: false, reason: 'qbo_kv_missing' };
  }
  const conn = await ensureAccess(env, kv, fetchImpl, now);
  if (!conn) return { posted: false, reason: 'not_connected' };
  if (event.realmId && String(event.realmId) !== String(conn.realmId)) {
    console.warn('QBO event realm does not match the connected company');
    return { posted: false, reason: 'realm_mismatch' };
  }
  const dedupeKey = 'qbo:posted:' + conn.realmId + ':' + event.id;
  const seen = await kv.get(dedupeKey);
  if (seen) return { posted: false, reason: 'duplicate' };
  const body = await qboGet(conn, '/payment/' + encodeURIComponent(event.id), fetchImpl);
  const payment = body && (body.Payment || body);
  if (!payment || payment.TotalAmt == null) return { posted: false, reason: 'payment_fetch_failed' };
  if (belowMinimum(payment.TotalAmt, minAmount(env))) return { posted: false, reason: 'below_minimum' };
  const text = paymentMessage({
    customer: await customerName(conn, payment, fetchImpl),
    amount: payment.TotalAmt,
    invoices: await invoiceNumbers(conn, payment, fetchImpl),
    date: payment.TxnDate,
    method: payment.PaymentMethodRef && payment.PaymentMethodRef.name
  });
  const ok = await postToSales(env, text, fetchImpl);
  if (!ok) return { posted: false, reason: 'slack_failed' };
  try {
    await kv.put(dedupeKey, '1', { expirationTtl: POSTED_TTL_SECONDS });
  } catch (e) {
    console.warn('QBO dedupe save failed');
  }
  return { posted: true, text };
}

export async function handleQboConnect(request, env) {
  if (!request || request.method !== 'GET') return json(405, { error: 'method_not_allowed' });
  let provided = '';
  try { provided = new URL(request.url).searchParams.get('token') || ''; } catch (e) { provided = ''; }
  if (!(await tokensMatch(provided, env && env.KIT_WEBHOOK_TOKEN))) return json(401, { error: 'unauthorized' });
  const clientId = String((env && env.QBO_CLIENT_ID) || '').trim();
  if (!clientId) return json(503, { error: 'qbo_not_configured' });
  const kv = env && env.QBO_KV;
  if (!isKv(kv)) return json(503, { error: 'qbo_kv_missing' });
  const state = randomState();
  await kv.put('qbo:state:' + state, '1', { expirationTtl: STATE_TTL_SECONDS });
  const authorize = new URL(AUTHORIZE_URL);
  authorize.searchParams.set('client_id', clientId);
  authorize.searchParams.set('response_type', 'code');
  authorize.searchParams.set('scope', 'com.intuit.quickbooks.accounting');
  authorize.searchParams.set('redirect_uri', REDIRECT_URI);
  authorize.searchParams.set('state', state);
  return Response.redirect(authorize.toString(), 302);
}

export async function handleQboCallback(request, env, fetchImpl = fetch, now = Date.now()) {
  if (!request || request.method !== 'GET') return html(405, 'Method not allowed');
  let params;
  try { params = new URL(request.url).searchParams; } catch (e) { return html(400, 'QuickBooks did not connect.'); }
  if (params.get('error')) return html(400, 'QuickBooks did not connect.');
  const code = params.get('code') || '';
  const state = params.get('state') || '';
  const realmId = params.get('realmId') || '';
  const kv = env && env.QBO_KV;
  if (!isKv(kv) || typeof kv.delete !== 'function') return html(503, 'QuickBooks storage is not configured.');
  if (!code || !state || !/^\d+$/.test(realmId)) return html(400, 'QuickBooks did not connect.');
  const stateKey = 'qbo:state:' + state;
  const found = await kv.get(stateKey);
  if (!found) return html(400, 'QuickBooks did not connect.');
  await kv.delete(stateKey);
  const tokens = await requestToken(env, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI
  }, fetchImpl);
  const record = connectionRecord(tokens, realmId, now, '');
  if (!record) return html(502, 'QuickBooks did not connect.');
  try {
    await kv.put(CONNECTION_KEY, JSON.stringify(record));
  } catch (e) {
    console.warn('QBO token save failed');
    return html(502, 'QuickBooks did not connect.');
  }
  return html(200, 'Connected. You can close this window.');
}

export async function handleQboWebhook(request, env, ctx, fetchImpl = fetch, now = Date.now()) {
  if (!request || request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  let raw = '';
  try { raw = await request.text(); } catch (e) { return json(400, { error: 'invalid_body' }); }
  if (raw.length > 524288) return json(401, { error: 'invalid_signature' });
  const header = request.headers.get('intuit-signature') || '';
  if (!(await verifyQboSignature(raw, header, env && env.QBO_WEBHOOK_VERIFIER))) {
    return json(401, { error: 'invalid_signature' });
  }
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch (e) { return json(200, { ok: true, ignored: true }); }
  const events = paymentEvents(body);
  const job = (async () => {
    for (const event of events) {
      try {
        await handlePaymentEvent(env, event, fetchImpl, now);
      } catch (e) {
        console.warn('QBO payment processing failed');
      }
    }
  })();
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job);
  else await job;
  return json(200, { ok: true });
}
