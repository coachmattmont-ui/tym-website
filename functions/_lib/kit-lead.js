// Slack alerts for real Kit form submissions. Layout Tool buyers are added
// through the Kit API and never hit a form, so they do not come through here.
// Kit webhooks are unsigned. The shared secret is the `token` query param.

import { json } from './http.js';
import { formatPhone, slackEscape } from './notify.js';

const TIMEOUT_MS = 4000;
const DEDUPE_TTL_SECONDS = 15 * 60;
const MAX_BODY_CHARS = 524288;

// Matt's three budget tiers. The theater form splits the top tier into
// $25–50k and $50k+. The Slack header uses Matt's tier. The budget line
// keeps the answer that was stored.
const TIER_UNDER = 'Under $10k';
const TIER_MID = '$10\u201325k';
const TIER_TOP = '$25k+';
const DETAIL_25 = '$25\u201350k';
const DETAIL_50 = '$50k+';

const BUDGETS = {
  'under-10k': [TIER_UNDER, TIER_UNDER],
  under10k: [TIER_UNDER, TIER_UNDER],
  '10-25k': [TIER_MID, TIER_MID],
  '25-50k': [TIER_TOP, DETAIL_25],
  '50k-plus': [TIER_TOP, DETAIL_50],
  '50k+': [TIER_TOP, DETAIL_50],
  '25k+': [TIER_TOP, TIER_TOP],
  '25k-plus': [TIER_TOP, TIER_TOP]
};

const STAGES = {
  researching: 'Just researching',
  planning: 'Actively planning',
  ready: 'Ready to buy'
};

const THEATER_QUOTE = {
  formId: '9802203',
  kind: 'theater',
  label: 'Theater quote',
  page: 'https://tymhomes.com/theater-quote/'
};
const THEATER_WARMUP = {
  formId: '9802227',
  kind: 'theater',
  label: 'Theater warm-up',
  page: 'https://tymhomes.com/theater-quote/'
};
const QUOTE_REQUEST = {
  formId: '9802227',
  kind: 'request',
  label: 'Quote request',
  page: 'https://tymhomes.com/not-a-fit/',
  header: 'New quote request'
};
const UTAH_THEATER = {
  formId: '9802227',
  kind: 'utah-theater',
  label: 'Utah home theater',
  page: 'https://tymhomes.com/utah/home-theater-installation/',
  header: 'New Utah home theater lead'
};
const LANDSCAPE = {
  formId: '9802227',
  kind: 'landscape',
  label: 'Utah landscape speakers',
  page: 'https://tymhomes.com/utah/landscape-speakers/',
  header: 'New Utah landscape speakers lead'
};
const ESTIMATE = {
  formId: '10094626',
  kind: 'estimate',
  label: 'Quote Tool',
  page: 'https://tymhomes.com/quote-tool/',
  header: 'New Quote Tool lead'
};
const DOWNLOAD = {
  formId: '10294616',
  kind: 'download',
  label: 'Free guides',
  page: 'https://tymhomes.com/guides/',
  header: 'New free download'
};
const BUNDLE = {
  formId: '9445280',
  kind: 'download',
  label: 'Wiring bundle',
  page: 'https://tymhomes.com/free-bundle/',
  header: 'New free download'
};
const PACKAGE = {
  formId: '9860945',
  kind: 'package',
  label: 'Aetherion Max order',
  page: 'https://tymhomes.com/packages/aetherion-max/',
  header: 'New package order'
};
const GENERIC = {
  formId: '',
  kind: 'generic',
  label: 'Kit form',
  page: '',
  header: 'New Kit form lead'
};

// Ids the site actually posts to. See functions/KIT-LEADS.md.
export const KIT_FORM_IDS = {
  '9802203': THEATER_QUOTE,
  '9802227': THEATER_WARMUP,
  '10094626': ESTIMATE,
  '9445280': BUNDLE,
  '10294616': DOWNLOAD,
  '9860945': PACKAGE
};

const FORM_ALIASES = {
  theater: { ids: ['9802203', '9802227'], profile: THEATER_QUOTE },
  'theater-quote': { ids: ['9802203', '9802227'], profile: THEATER_QUOTE },
  'theater-qualified': { ids: ['9802203'], profile: THEATER_QUOTE },
  qualified: { ids: ['9802203'], profile: THEATER_QUOTE },
  '9802203': { ids: ['9802203'], profile: THEATER_QUOTE },
  warmup: { ids: ['9802227'], profile: THEATER_WARMUP },
  'theater-warmup': { ids: ['9802227'], profile: THEATER_WARMUP },
  'not-a-fit': { ids: ['9802227'], profile: QUOTE_REQUEST },
  '9802227': { ids: ['9802227'], profile: THEATER_WARMUP },
  estimate: { ids: ['10094626'], profile: ESTIMATE },
  'quote-tool': { ids: ['10094626'], profile: ESTIMATE },
  yourtech: { ids: ['10094626'], profile: ESTIMATE },
  '10094626': { ids: ['10094626'], profile: ESTIMATE },
  guides: { ids: ['10294616'], profile: DOWNLOAD },
  'free-guides': { ids: ['10294616'], profile: DOWNLOAD },
  '10294616': { ids: ['10294616'], profile: DOWNLOAD },
  bundle: { ids: ['9445280'], profile: BUNDLE },
  'free-bundle': { ids: ['9445280'], profile: BUNDLE },
  '9445280': { ids: ['9445280'], profile: BUNDLE },
  package: { ids: ['9860945'], profile: PACKAGE },
  aetherion: { ids: ['9860945'], profile: PACKAGE },
  'aetherion-max': { ids: ['9860945'], profile: PACKAGE },
  '9860945': { ids: ['9860945'], profile: PACKAGE }
};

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

function subscriberId(value) {
  const id = String(value ?? '').trim();
  return /^\d+$/.test(id) ? id : '';
}

export function asFieldMap(fields) {
  if (!fields) return {};
  if (Array.isArray(fields)) {
    const out = {};
    for (const item of fields) {
      if (!item || typeof item !== 'object') continue;
      const key = item.key || item.name || item.label;
      if (key) out[String(key)] = item.value;
    }
    return out;
  }
  if (typeof fields === 'object') return fields;
  return {};
}

export function field(fields, ...names) {
  const wanted = new Set(names.map(name => name.toLowerCase().replace(/\s+/g, '_')));
  for (const [key, value] of Object.entries(asFieldMap(fields))) {
    const norm = String(key).toLowerCase().replace(/\s+/g, '_');
    if (!wanted.has(norm)) continue;
    const text = plain(value, 500);
    if (text) return text;
  }
  return '';
}

function mergeFields(primary, fallback) {
  const out = { ...asFieldMap(fallback) };
  for (const [key, value] of Object.entries(asFieldMap(primary))) {
    if (plain(value, 500)) out[key] = value;
  }
  return out;
}

function budgetKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\$/g, '')
    .replace(/\s+/g, '');
}

export function budgetDisplay(value) {
  const key = budgetKey(value);
  if (!key) return { tier: '', detail: '' };
  const match = BUDGETS[key];
  if (match) return { tier: match[0], detail: match[1] };
  const raw = plain(value, 40);
  return raw ? { tier: raw, detail: raw } : { tier: '', detail: '' };
}

function stageLabel(value) {
  const raw = plain(value, 80);
  if (!raw) return '';
  return STAGES[raw.toLowerCase()] || raw;
}

function aliasFor(formParam) {
  const key = String(formParam || '').trim().toLowerCase();
  return key ? FORM_ALIASES[key] || null : null;
}

// Query param picks the source. A payload form id from another form is skipped
// so an estimate signup cannot be labeled as theater.
export function resolveProfile(formParam, eventFormId, fields) {
  const alias = aliasFor(formParam);
  const eventId = subscriberId(eventFormId);
  if (alias && eventId && !alias.ids.includes(eventId)) return null;
  let profile = (eventId && KIT_FORM_IDS[eventId] && (!alias || alias.ids.includes(eventId)))
    ? KIT_FORM_IDS[eventId]
    : (alias ? alias.profile : GENERIC);
  const source = field(fields, 'source');
  if (profile.formId === '9802227' && /quote request/i.test(source)) profile = QUOTE_REQUEST;
  if (profile.formId === '9802227' && /utah home theater/i.test(source)) profile = UTAH_THEATER;
  if (/utah landscape speakers/i.test(source)) profile = LANDSCAPE;
  return profile;
}

function kitSubscriberUrl(id) {
  const safe = subscriberId(id);
  return safe ? 'https://app.kit.com/subscribers/' + safe : '';
}

function detailBits(profile, fields, budget) {
  const source = field(fields, 'source');
  const pack = field(fields, 'package', 'interest');
  const estimate = field(fields, 'estimate', 'estimate_text', 'range_text');
  const stage = stageLabel(field(fields, 'stage'));
  const notes = plain(field(fields, 'quote_details', 'note', 'notes'), 180);
  if (profile.kind === 'estimate') {
    return [
      estimate ? 'Estimate: ' + estimate : '',
      pack ? 'Package: ' + pack : ''
    ].filter(Boolean);
  }
  if (profile.kind === 'package') {
    return [pack ? 'Package: ' + pack : ''].filter(Boolean);
  }
  if (profile.kind === 'request') {
    return [
      budget.detail ? 'Budget: ' + budget.detail : '',
      source ? 'Interest: ' + source : '',
      notes ? 'Notes: ' + notes : ''
    ].filter(Boolean);
  }
  if (profile.kind === 'utah-theater') {
    const city = field(fields, 'zip', 'zip_code', 'city');
    const utahNotes = plain(field(fields, 'quote_details', 'note', 'notes'), 400);
    return [
      city ? 'City: ' + city : '',
      utahNotes ? 'Notes: ' + utahNotes : ''
    ].filter(Boolean);
  }
  if (profile.kind === 'landscape') {
    const city = field(fields, 'zip', 'zip_code', 'city');
    return [
      'Interest: Utah landscape speakers',
      city ? 'City: ' + city : '',
      notes ? 'Notes: ' + notes : ''
    ].filter(Boolean);
  }
  if (profile.kind === 'theater') {
    return [
      budget.detail ? 'Budget: ' + budget.detail : '',
      (source || profile.label) ? 'Interest: ' + (source || profile.label) : '',
      stage ? 'Stage: ' + stage : ''
    ].filter(Boolean);
  }
  const interest = pack || source || profile.label;
  return [interest ? 'Interest: ' + interest : ''].filter(Boolean);
}

export function leadMessage(lead) {
  let header = lead.header || 'New Kit form lead';
  if (lead.kind === 'theater') header = lead.tier ? 'New theater lead · ' + lead.tier : 'New theater lead';
  const lines = ['*' + slackEscape(header) + '*', '*' + slackEscape(lead.name || 'Unknown name') + '*'];
  const contact = [lead.email, lead.phone].filter(Boolean).map(slackEscape);
  if (contact.length) lines.push(contact.join(' · '));
  const detail = (lead.details || []).filter(Boolean).map(slackEscape);
  if (detail.length) lines.push(detail.join(' · '));
  const tail = [];
  if (lead.page) tail.push('Source: ' + lead.page);
  if (lead.kitUrl) tail.push('<' + lead.kitUrl + '|Kit subscriber>');
  if (tail.length) lines.push(tail.join(' · '));
  return lines.join('\n');
}

export function formatKitLead({ form, eventFormId, subscriber }) {
  const person = subscriber && typeof subscriber === 'object' ? subscriber : {};
  const fields = asFieldMap(person.fields);
  const profile = resolveProfile(form, eventFormId, fields);
  if (!profile) return null;
  const budget = budgetDisplay(field(fields, 'budget'));
  const lead = {
    kind: profile.kind,
    header: profile.header || '',
    tier: profile.kind === 'theater' ? budget.tier : '',
    name: plain(person.first_name, 80) || plain(field(fields, 'first_name'), 80) || 'Unknown name',
    email: plain(person.email_address || person.email, 120),
    phone: formatPhone(field(fields, 'phone', 'phone_number', 'mobile')),
    details: detailBits(profile, fields, budget),
    page: profile.page,
    kitUrl: kitSubscriberUrl(person.id)
  };
  return { profile, lead, text: leadMessage(lead) };
}

function needsLookup(profile, fields) {
  if (!profile) return false;
  if (profile.kind === 'theater') return !field(fields, 'budget') || !field(fields, 'phone');
  if (profile.kind === 'estimate') return !field(fields, 'estimate', 'estimate_text', 'range_text', 'package') || !field(fields, 'phone');
  if (profile.kind === 'package') return !field(fields, 'package') || !field(fields, 'phone');
  if (profile.kind === 'request') return !field(fields, 'source') && !field(fields, 'quote_details');
  if (profile.kind === 'utah-theater') return !field(fields, 'phone') || !field(fields, 'quote_details', 'note', 'notes');
  if (profile.kind === 'landscape') return !field(fields, 'phone') || !field(fields, 'quote_details', 'note', 'notes');
  return Object.keys(asFieldMap(fields)).length === 0;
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

async function sha256(text) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
}

// Hash both sides first so a length mismatch cannot short-circuit the compare.
function fixedTimeEqual(left, right) {
  if (typeof crypto.subtle.timingSafeEqual === 'function') return crypto.subtle.timingSafeEqual(left, right);
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function tokensMatch(provided, expected) {
  const exp = String(expected ?? '').trim();
  if (!exp) return false;
  const [left, right] = await Promise.all([
    sha256(String(provided ?? '').trim()),
    sha256(exp)
  ]);
  return fixedTimeEqual(left, right);
}

function isKv(value) {
  return !!value && typeof value.get === 'function' && typeof value.put === 'function';
}

// Prefer the KIT_LEADS binding. If that name is not bound, use another KV
// namespace already on the environment. R2 also has get/put, so require list
// and delete and skip anything with head.
function leadsKv(env) {
  if (!env || typeof env !== 'object') return null;
  if (isKv(env.KIT_LEADS)) return env.KIT_LEADS;
  let values = [];
  try { values = Object.values(env); } catch (e) { return null; }
  for (const value of values) {
    if (!isKv(value) || typeof value.list !== 'function' || typeof value.delete !== 'function') continue;
    if (typeof value.head === 'function') continue;
    return value;
  }
  return null;
}

async function dedupeKey(profile, subscriber, eventId) {
  const id = subscriberId(subscriber && subscriber.id);
  const email = plain(subscriber && (subscriber.email_address || subscriber.email), 120).toLowerCase();
  const who = id || email;
  if (!who && !eventId) return '';
  const basis = eventId ? 'event:' + String(eventId).slice(0, 80) : (profile.formId || profile.kind) + ':' + who;
  const digest = await sha256(basis);
  const hex = [...new Uint8Array(digest)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
  return 'kit-lead:' + hex;
}

async function alreadyPosted(kv, key) {
  if (!kv || !key) return false;
  try {
    const hit = await kv.get(key);
    return hit != null && hit !== '';
  } catch (e) {
    console.warn('Kit lead dedupe read failed');
    return false;
  }
}

async function rememberPost(kv, key) {
  if (!kv || !key) return;
  try {
    await kv.put(key, '1', { expirationTtl: DEDUPE_TTL_SECONDS });
  } catch (e) {
    console.warn('Kit lead dedupe write failed');
  }
}

async function lookupSubscriber(env, id, fetchImpl) {
  const safeId = subscriberId(id);
  if (!safeId) return null;
  const key = String((env && env.KIT_API_KEY) || '').trim();
  if (!key) {
    console.warn('KIT_API_KEY is not set; Kit lead fields were not loaded');
    return null;
  }
  try {
    const res = await timedFetch(fetchImpl, 'https://api.kit.com/v4/subscribers/' + safeId, {
      headers: { 'x-kit-api-key': key, accept: 'application/json' }
    });
    if (!res || !res.ok) {
      console.warn('Kit subscriber lookup failed');
      return null;
    }
    const body = await res.json();
    return body && body.subscriber ? body.subscriber : null;
  } catch (e) {
    console.warn('Kit subscriber lookup failed');
    return null;
  }
}

// Free download signups (guides, prewire checklist, wiring bundle) are not
// follow-up leads, so they never send an alert. Matt, Dec 21, 2026.
export const SKIP_ALERT_FORM_IDS = new Set(['9445280', '10294616']);

// Quo SMS webhook (Grok Bot "Follow-up Leads" routine) when both settings
// exist; otherwise the legacy Slack incoming webhook (SLACK_LEADS_WEBHOOK_URL).
export function leadDestination(env) {
  const url = httpsUrl(env && env.QUO_FOLLOWUP_WEBHOOK_URL);
  const secret = String((env && env.QUO_FOLLOWUP_WEBHOOK_SECRET) || '').trim();
  if (url && secret) return { kind: 'quo', url, secret };
  const slack = httpsUrl(env && env.SLACK_LEADS_WEBHOOK_URL);
  return slack ? { kind: 'slack', url: slack } : null;
}

function plainFromSlack(text) {
  return String(text || '')
    .replace(/<([^|>]+)\|[^>]+>/g, '$1')
    .replace(/\*/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

export function leadPayload(formatted) {
  const lead = formatted.lead || {};
  return {
    type: 'follow_up_lead',
    source: 'tym_kit_form',
    business: 'Tym',
    form_id: (formatted.profile && formatted.profile.formId) || '',
    form: (formatted.profile && formatted.profile.label) || '',
    kind: lead.kind || '',
    name: lead.name || '',
    email: lead.email || '',
    phone: lead.phone || '',
    details: (lead.details || []).filter(Boolean),
    page: lead.page || '',
    kit_url: lead.kitUrl || '',
    text: plainFromSlack(formatted.text)
  };
}

// Site forms call this directly so a lead can alert before Kit confirms anyone.
export async function deliverLeadAlert(env, formatted, fetchImpl = fetch) {
  const dest = leadDestination(env);
  if (!dest) {
    console.warn('No Quo or Slack destination configured; site lead was not posted');
    return { ok: false, reason: 'destination_not_configured' };
  }
  const ok = await postLead(dest, formatted, fetchImpl);
  return { ok, kind: dest.kind, reason: ok ? '' : 'alert_failed' };
}

async function postLead(dest, formatted, fetchImpl) {
  if (dest.kind === 'quo') {
    try {
      const res = await timedFetch(fetchImpl, dest.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + dest.secret },
        body: JSON.stringify(leadPayload(formatted))
      });
      if (res && res.ok) return true;
    } catch (e) {
      // Reported by the caller so Kit can retry.
    }
    console.warn('Kit lead Quo post failed');
    return false;
  }
  return postToSlack(dest.url, formatted.text, fetchImpl);
}

async function postToSlack(url, text, fetchImpl) {
  try {
    const res = await timedFetch(fetchImpl, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text })
    });
    if (res && res.ok) return true;
  } catch (e) {
    // Slack failure is reported by the caller so Kit can retry.
  }
  console.warn('Kit lead Slack post failed');
  return false;
}

const FORM_EVENTS = new Set(['subscriber.form_subscribe', 'subscriber.subscribed_to_form']);

export function eventsFromPayload(body) {
  if (!body || typeof body !== 'object') return [];
  if (Array.isArray(body.events)) {
    return body.events.slice(0, 100).map(event => {
      const data = event && event.data && typeof event.data === 'object' ? event.data : {};
      const form = data.form && typeof data.form === 'object' ? data.form : {};
      return {
        id: event && event.id ? String(event.id) : '',
        type: event && event.type ? String(event.type) : '',
        subscriber: data.subscriber || null,
        formId: form.id || ''
      };
    }).filter(event => !event.type || FORM_EVENTS.has(event.type));
  }
  if (body.subscriber && typeof body.subscriber === 'object') {
    return [{
      id: '',
      type: 'subscriber.form_subscribe',
      subscriber: body.subscriber,
      formId: body.form_id || body.formId || (body.form && body.form.id) || ''
    }];
  }
  return [];
}

export async function handleKitLead(request, env, fetchImpl = fetch) {
  if (!request || request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  let provided = '';
  try { provided = new URL(request.url).searchParams.get('token') || ''; } catch (e) { provided = ''; }
  const expected = env && env.KIT_WEBHOOK_TOKEN;
  if (!(await tokensMatch(provided, expected))) return json(401, { error: 'unauthorized' });

  let raw = '';
  try { raw = await request.text(); } catch (e) { return json(400, { error: 'invalid_body' }); }
  if (raw.length > MAX_BODY_CHARS) return json(200, { ok: true, ignored: true });
  let body;
  try { body = raw ? JSON.parse(raw) : {}; } catch (e) { return json(400, { error: 'invalid_json' }); }

  const dest = leadDestination(env);
  if (!dest) {
    console.warn('No Quo or Slack destination configured; Kit lead was not posted');
    return json(200, { ok: true, posted: 0, reason: 'destination_not_configured' });
  }

  let formParam = '';
  try { formParam = new URL(request.url).searchParams.get('form') || ''; } catch (e) { formParam = ''; }
  const events = eventsFromPayload(body);
  if (!events.length) return json(200, { ok: true, ignored: true, posted: 0 });

  const kv = leadsKv(env);
  let posted = 0;
  let duplicates = 0;
  let failed = false;

  for (const event of events) {
    const subscriber = event.subscriber && typeof event.subscriber === 'object' ? { ...event.subscriber } : null;
    if (!subscriber) continue;
    const early = resolveProfile(formParam, event.formId, subscriber.fields);
    if (!early) continue;
    if (needsLookup(early, subscriber.fields)) {
      const loaded = await lookupSubscriber(env, subscriber.id, fetchImpl);
      if (loaded) {
        subscriber.fields = mergeFields(subscriber.fields, loaded.fields);
        if (!subscriber.first_name && loaded.first_name) subscriber.first_name = loaded.first_name;
        if (!subscriber.email_address && loaded.email_address) subscriber.email_address = loaded.email_address;
      }
    }
    const formatted = formatKitLead({ form: formParam, eventFormId: event.formId, subscriber });
    if (!formatted || !formatted.lead.email) continue;
    if (formatted.profile && (formatted.profile.kind === 'download' || SKIP_ALERT_FORM_IDS.has(formatted.profile.formId))) {
      continue;
    }
    const key = await dedupeKey(formatted.profile, subscriber, event.id);
    if (await alreadyPosted(kv, key)) {
      duplicates += 1;
      continue;
    }
    const ok = await postLead(dest, formatted, fetchImpl);
    if (!ok) {
      failed = true;
      continue;
    }
    posted += 1;
    await rememberPost(kv, key);
  }

  if (failed) return json(502, { error: 'slack_failed', posted });
  return json(200, { ok: true, posted, duplicate: posted === 0 && duplicates > 0 });
}

// Training Zone uses a different Kit account. Its fields stay on the webhook
// payload. KIT_API_KEY belongs to the Tym account and is not used here.
export const TZ_FORMS = {
  '9699907': {
    formId: '9699907',
    header: ':clipboard: New Lead - 90 Day Shot Program',
    label: '90 Day Shot Program'
  },
  '9866441': {
    formId: '9866441',
    header: 'New Lead - Shot Camp',
    label: 'Shot Camp'
  },
  '9451557': {
    formId: '9451557',
    header: 'New Academy phone call request',
    label: 'Academy Phone Call'
  },
  '9451552': {
    formId: '9451552',
    header: 'New Academy waiting list signup',
    label: 'Academy Waiting List'
  }
};

const TZ_GENERIC_HEADER = 'New Training Zone signup';

// After Name, Email, and Phone, the Zapier field order is grade, then best
// time to call, then the form name. The other custom fields sit between phone
// and grade so a 90 Day payload with only the Zapier fields stays in that order.
const TZ_FIELD_LINES = [
  { keys: ['athlete_s_name', "athlete's_name"], label: "Athlete's Name" },
  { keys: ['parents_name'], label: 'Parents Name' },
  { keys: ['athlete_s_grade', "athlete's_grade"], label: "Athlete's Grade" },
  { keys: ['sport_of_interest'], label: 'Sport of Interest' },
  { keys: ['best_time_to_call'], label: 'Best Time to Call' }
];

export function tzProfile(formParam, eventFormId) {
  const paramId = subscriberId(formParam);
  const eventId = subscriberId(eventFormId);
  if (paramId && eventId && paramId !== eventId) return null;
  const id = paramId || eventId;
  if (id && TZ_FORMS[id]) return TZ_FORMS[id];
  if (id) return { formId: id, header: TZ_GENERIC_HEADER, label: id };
  return { formId: '', header: TZ_GENERIC_HEADER, label: 'Training Zone' };
}

export function formatTzLead({ form, eventFormId, subscriber }) {
  const person = subscriber && typeof subscriber === 'object' ? subscriber : {};
  const fields = asFieldMap(person.fields);
  const profile = tzProfile(form, eventFormId);
  if (!profile) return null;
  const name = plain(person.first_name, 80) || field(fields, 'first_name');
  const email = plain(person.email_address || person.email, 120);
  const phoneRaw = field(fields, 'phone_number', 'phone');
  const lines = [profile.header];
  if (name) lines.push('Name: ' + slackEscape(name));
  if (email) lines.push('Email: ' + slackEscape(email));
  if (phoneRaw) lines.push('Phone: ' + slackEscape(formatPhone(phoneRaw)));
  for (const row of TZ_FIELD_LINES) {
    const value = field(fields, ...row.keys);
    if (value) lines.push(row.label + ': ' + slackEscape(value));
  }
  lines.push('Form: ' + profile.label);
  return { profile, email, text: lines.join('\n') };
}

async function tzDedupeKey(profile, subscriber, eventId) {
  const id = subscriberId(subscriber && subscriber.id);
  const email = plain(subscriber && (subscriber.email_address || subscriber.email), 120).toLowerCase();
  const who = id || email;
  if (!who && !eventId) return '';
  const basis = 'tz:' + (eventId ? 'event:' + String(eventId).slice(0, 80) : (profile.formId || 'signup') + ':' + who);
  const digest = await sha256(basis);
  const hex = [...new Uint8Array(digest)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
  return 'tz-lead:' + hex;
}

export async function handleTzLead(request, env, fetchImpl = fetch) {
  if (!request || request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  let provided = '';
  try { provided = new URL(request.url).searchParams.get('token') || ''; } catch (e) { provided = ''; }
  if (!(await tokensMatch(provided, env && env.KIT_WEBHOOK_TOKEN))) return json(401, { error: 'unauthorized' });

  let raw = '';
  try { raw = await request.text(); } catch (e) { return json(400, { error: 'invalid_body' }); }
  if (raw.length > MAX_BODY_CHARS) return json(200, { ok: true, ignored: true });
  let body;
  try { body = raw ? JSON.parse(raw) : {}; } catch (e) { return json(400, { error: 'invalid_json' }); }

  const slackUrl = httpsUrl(env && env.SLACK_TZ_LEADS_WEBHOOK_URL);
  if (!slackUrl) {
    console.warn('SLACK_TZ_LEADS_WEBHOOK_URL is not set; Training Zone lead was not posted');
    return json(200, { ok: true, posted: 0, reason: 'slack_not_configured' });
  }

  let formParam = '';
  try { formParam = new URL(request.url).searchParams.get('form') || ''; } catch (e) { formParam = ''; }
  const events = eventsFromPayload(body);
  if (!events.length) return json(200, { ok: true, ignored: true, posted: 0 });

  const kv = leadsKv(env);
  let posted = 0;
  let duplicates = 0;
  let failed = false;

  for (const event of events) {
    const subscriber = event.subscriber && typeof event.subscriber === 'object' ? event.subscriber : null;
    if (!subscriber) continue;
    const formatted = formatTzLead({ form: formParam, eventFormId: event.formId, subscriber });
    if (!formatted || !formatted.email) continue;
    const key = await tzDedupeKey(formatted.profile, subscriber, event.id);
    if (await alreadyPosted(kv, key)) {
      duplicates += 1;
      continue;
    }
    const ok = await postToSlack(slackUrl, formatted.text, fetchImpl);
    if (!ok) {
      failed = true;
      continue;
    }
    posted += 1;
    await rememberPost(kv, key);
  }

  if (failed) return json(502, { error: 'slack_failed', posted });
  return json(200, { ok: true, posted, duplicate: posted === 0 && duplicates > 0 });
}
