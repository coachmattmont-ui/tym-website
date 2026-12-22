// Sale alerts for the Layout Tool. Nothing here may break checkout: every
// network step is wrapped, time boxed, and reports false instead of throwing.

export const SALE_PRODUCT = 'Layout Tool (30-day editing)';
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

export function formatPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  const local = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (local.length === 10) return `(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}`;
  return plain(raw, 32);
}

export function saleFromSession(session, projectId, nowMs = Date.now()) {
  const details = (session && session.customer_details) || {};
  return {
    name: plain(details.name, 80) || 'Unknown name',
    email: plain(details.email || (session && session.customer_email), 120),
    phone: plain(details.phone, 32),
    amountCents: session && session.amount_total,
    currency: session && session.currency,
    projectId: projectId || '',
    whenMs: nowMs
  };
}

export function saleMessage(sale) {
  const head = `*${slackEscape(sale.name)}* bought *${SALE_PRODUCT}* for *${formatMoney(sale.amountCents, sale.currency)}*`;
  const bits = [];
  if (sale.email) bits.push(slackEscape(sale.email));
  if (sale.phone) bits.push(slackEscape(formatPhone(sale.phone)));
  return bits.length ? head + '\n' + bits.join(' · ') : head;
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

function httpsEnv(env, name) {
  return httpsUrl(env && env[name]);
}

// Quo SMS webhook (Grok Bot "Sales & Layout Tool" routine) when both settings
// exist; otherwise the legacy Slack incoming webhook (YT_SALES_WEBHOOK_URL).
export function saleDestination(env) {
  const url = httpsEnv(env, 'QUO_SALES_WEBHOOK_URL');
  const secret = String((env && env.QUO_SALES_WEBHOOK_SECRET) || '').trim();
  if (url && secret) return { kind: 'quo', url, secret };
  const slack = httpsEnv(env, 'YT_SALES_WEBHOOK_URL');
  return slack ? { kind: 'slack', url: slack } : null;
}

function plainText(value) {
  return String(value || '').replace(/\*/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

export function salePayload(sale) {
  const text = plainText(saleMessage(sale));
  return {
    type: 'sale',
    source: 'layout_tool_stripe',
    business: 'Tym',
    product: SALE_PRODUCT,
    name: sale.name,
    email: sale.email || '',
    phone: sale.phone ? formatPhone(sale.phone) : '',
    amount: formatMoney(sale.amountCents, sale.currency),
    amount_cents: Number.isInteger(sale.amountCents) ? sale.amountCents : 0,
    currency: String(sale.currency || 'usd').toLowerCase(),
    project_id: sale.projectId || '',
    text
  };
}

export async function postSaleToSlack(env, sale, fetchImpl = fetch) {
  try {
    const dest = saleDestination(env);
    if (!dest) return false;
    const headers = { 'content-type': 'application/json' };
    let body;
    if (dest.kind === 'quo') {
      headers.authorization = 'Bearer ' + dest.secret;
      body = salePayload(sale);
    } else {
      body = { text: saleMessage(sale) };
    }
    const res = await timedFetch(fetchImpl, dest.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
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
