// Sale alerts for the Layout Tool. Nothing here may break checkout: every
// network step is wrapped, time boxed, and reports false instead of throwing.

export const SALE_PRODUCT = 'Layout project editing, 30 days';
export const KIT_TAG_NAME = 'layout-tool-purchaser';

const TIMEOUT_MS = 4000;

function httpsUrl(raw) {
  try {
    const url = new URL(String(raw || '').trim());
    return url.protocol === 'https:' ? url.toString() : '';
  } catch (e) {
    return '';
  }
}

function plain(value, max) {
  return String(value || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Slack mrkdwn: escape the three control characters so a buyer name cannot
// ping a channel or build a link.
export function slackEscape(value) {
  return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function formatMoney(amountCents, currency) {
  const cents = Number.isInteger(amountCents) ? amountCents : 0;
  const code = String(currency || 'usd').toUpperCase();
  const amount = (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (code === 'USD' ? '$' : code + ' ') + amount;
}

export function formatMountainTime(ms) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    weekday: 'short', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
  }).formatToParts(new Date(ms));
  const get = type => (parts.find(p => p.type === type) || {}).value || '';
  return `${get('hour')}:${get('minute')} ${get('dayPeriod')} ${get('timeZoneName')}, ${get('weekday')} ${get('month')} ${get('day')}`;
}

export function saleFromSession(session, projectId, nowMs = Date.now()) {
  const details = (session && session.customer_details) || {};
  return {
    name: plain(details.name, 80) || 'Unknown name',
    email: plain(details.email || (session && session.customer_email), 120),
    amountCents: session && session.amount_total,
    currency: session && session.currency,
    projectId: projectId || '',
    whenMs: nowMs
  };
}

export function saleMessage(sale) {
  const email = sale.email ? ` (${slackEscape(sale.email)})` : '';
  const head = `🟢 New Layout Tool sale: ${slackEscape(sale.name)}${email}, ${formatMoney(sale.amountCents, sale.currency)}, ${SALE_PRODUCT}`;
  const tail = [formatMountainTime(sale.whenMs)];
  if (sale.projectId) tail.push('project ' + slackEscape(sale.projectId));
  return head + '\n' + tail.join(' · ');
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

export async function postSaleToSlack(env, sale, fetchImpl = fetch) {
  try {
    const url = httpsUrl(env && env.YT_SALES_WEBHOOK_URL);
    if (!url) return false;
    const res = await timedFetch(fetchImpl, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: saleMessage(sale) })
    });
    return !!(res && res.ok);
  } catch (e) {
    return false;
  }
}

// Adds the buyer to Kit and tags them. Needs a Kit API key (KIT_API_KEY) set as
// an encrypted Pages variable. With no key this does nothing. Never enrolls the
// buyer in a sequence or form, so Kit sends no email from this call.
export async function addBuyerToKit(env, sale, fetchImpl = fetch) {
  try {
    const key = String((env && env.KIT_API_KEY) || '').trim();
    if (!key || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(sale.email || '')) return false;
    const headers = { 'x-kit-api-key': key, 'content-type': 'application/json', accept: 'application/json' };
    const api = 'https://api.kit.com/v4';
    const first = plain(sale.name, 80).split(' ')[0] || null;
    const sub = await timedFetch(fetchImpl, api + '/subscribers', {
      method: 'POST',
      headers,
      body: JSON.stringify({ email_address: sale.email, first_name: first })
    });
    if (!sub.ok) return false;
    // Creating a tag that already exists returns the existing tag.
    const tagRes = await timedFetch(fetchImpl, api + '/tags', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: KIT_TAG_NAME })
    });
    if (!tagRes.ok) return false;
    const tagBody = await tagRes.json();
    const tagId = tagBody && tagBody.tag && tagBody.tag.id;
    if (!tagId) return false;
    const tagged = await timedFetch(fetchImpl, api + '/tags/' + encodeURIComponent(tagId) + '/subscribers', {
      method: 'POST',
      headers,
      body: JSON.stringify({ email_address: sale.email })
    });
    return !!tagged.ok;
  } catch (e) {
    return false;
  }
}

export async function notifySale(env, sale, fetchImpl = fetch) {
  const [slack, kit] = await Promise.all([
    postSaleToSlack(env, sale, fetchImpl),
    addBuyerToKit(env, sale, fetchImpl)
  ]);
  return { slack, kit };
}
