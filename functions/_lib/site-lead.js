// Same-origin lead intake for pages that used to POST Kit forms from the
// browser. Kit form 9802227 uses double opt-in, so those signups stayed
// unconfirmed and the form webhook never alerted. This path alerts first,
// then upserts an active Kit subscriber. A Kit failure does not undo the alert.

import { createAttemptLimiter } from './access-code.js';
import { json } from './http.js';
import { deliverLeadAlert, formatKitLead } from './kit-lead.js';

const takeLeadAttempt = createAttemptLimiter({ limit: 6, windowMs: 15 * 60 * 1000 });
const TIMEOUT_MS = 4000;
const MAX_BODY_CHARS = 20000;

const WIRED = { yes: 'Yes', partly: 'Partly', no: 'Not yet', unsure: 'Not sure' };
const THEATER_READY = { yes: 'Yes', building: 'Still being built', planning: 'Just planning' };
const YARD_READY = { yes: 'Yes', building: 'Landscaping in progress', planning: 'Just planning' };
const GEAR = { none: 'Need help picking', some: 'Some of it', all: 'All of it' };
const WHEN = { asap: 'As soon as we can', '30': 'Within 30 days', later: 'Later' };
const STAGE_LABELS = {
  researching: 'Just researching',
  planning: 'Actively planning',
  ready: 'Ready to buy'
};
const QUALIFIED_BUDGETS = { '25-50k': true, '50k-plus': true };
const BUDGETS = { 'under-10k': true, '10-25k': true, '25-50k': true, '50k-plus': true };

const FORMS = {
  'utah-theater': {
    formId: '9802227',
    source: 'Utah Home Theater Installation',
    tag: 'source-utah-home-theater'
  },
  'utah-landscape': {
    formId: '9802227',
    source: 'Utah landscape speakers',
    tag: 'source-utah-landscape-speakers'
  },
  'theater-quote': {
    formId: '',
    source: '',
    tag: 'source-theater-quote'
  }
};

function plain(value, max) {
  if (value == null || typeof value === 'object') return '';
  return String(value).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function clientIp(request) {
  return request.headers.get('cf-connecting-ip')
    || String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
}

function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch (e) {
    return false;
  }
}

function emailOk(value) {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
}

function phoneOk(value) {
  const raw = String(value || '').trim();
  if (!raw || /[a-z]/i.test(raw)) return false;
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

function honeypotFilled(body) {
  return !!plain(body && (body.website || body.company || body.hp), 200);
}

function choice(map, value) {
  const key = plain(value, 40);
  return key && map[key] ? map[key] : '';
}

function utahDetails(kind, answers) {
  const readyMap = kind === 'utah-landscape' ? YARD_READY : THEATER_READY;
  const lines = kind === 'utah-landscape'
    ? [
      'Wired: ' + (choice(WIRED, answers.wired) || 'Not answered'),
      'Yard finished: ' + (choice(readyMap, answers.ready) || 'Not answered'),
      'Speakers: ' + (choice(GEAR, answers.gear) || 'Not answered'),
      'Timing: ' + (choice(WHEN, answers.when) || 'Not answered'),
      answers.city ? 'City: ' + answers.city : '',
      answers.photos ? 'Photos selected: ' + answers.photos : '',
      answers.notes ? 'Notes: ' + answers.notes : ''
    ]
    : [
      'Utah home theater installation',
      answers.city ? 'City/ZIP: ' + answers.city : '',
      answers.wired ? 'Wired: ' + (choice(WIRED, answers.wired) || answers.wired) : '',
      answers.ready ? 'Room ready: ' + (choice(readyMap, answers.ready) || answers.ready) : '',
      answers.gear ? 'Equipment: ' + (choice(GEAR, answers.gear) || answers.gear) : '',
      answers.when ? 'Timing: ' + (choice(WHEN, answers.when) || answers.when) : '',
      answers.photos ? 'Photos selected: ' + answers.photos : '',
      answers.notes ? 'Notes: ' + answers.notes : ''
    ];
  return lines.filter(Boolean).join(kind === 'utah-landscape' ? ' · ' : ' | ').slice(0, 500);
}

export function isQualifiedTheater(ready, budget, stage) {
  return ready === 'yes' && !!QUALIFIED_BUDGETS[budget] && (stage === 'planning' || stage === 'ready');
}

export function cleanSiteLead(body) {
  const src = body && typeof body === 'object' ? body : {};
  const form = plain(src.form, 40);
  const profile = FORMS[form] || null;
  const name = plain(src.name || src.firstName || src.first_name, 80);
  const email = plain(src.email || src.email_address, 120).toLowerCase();
  const phone = plain(src.phone, 32);
  const city = plain(src.city || src.zip, 80);
  const notes = plain(src.notes || src.note, 400);
  const photos = plain(src.photos, 200);
  const wired = plain(src.wired, 40);
  const ready = plain(src.ready, 40);
  const gear = plain(src.gear, 40);
  const when = plain(src.when, 40);
  const budget = plain(src.budget, 40);
  const stage = plain(src.stage, 40);
  return {
    form,
    profile,
    name,
    email,
    phone,
    city,
    notes,
    photos,
    wired,
    ready,
    gear,
    when,
    budget,
    stage
  };
}

export function siteLeadProblem(lead) {
  if (!lead.profile) return 'Unknown form.';
  if (!lead.name) return 'Please add your name.';
  if (!emailOk(lead.email)) return 'Enter a valid email.';
  if (!phoneOk(lead.phone)) return 'Enter a phone number with at least 10 digits.';
  if (lead.form === 'utah-theater' && !lead.city) return 'Please add your city or ZIP.';
  if (lead.form === 'theater-quote') {
    if (lead.ready !== 'yes' && lead.ready !== 'no') return 'Please answer every question.';
    if (!BUDGETS[lead.budget]) return 'Please answer every question.';
    if (!STAGE_LABELS[lead.stage]) return 'Please answer every question.';
  }
  return '';
}

export function kitFieldsFor(lead) {
  if (lead.form === 'theater-quote') {
    const qualified = isQualifiedTheater(lead.ready, lead.budget, lead.stage);
    return {
      formId: qualified ? '9802203' : '9802227',
      source: qualified ? 'Theater Qualified' : 'Theater Warm-Up',
      fields: {
        first_name: lead.name,
        phone: lead.phone,
        budget: lead.budget,
        stage: STAGE_LABELS[lead.stage] || lead.stage,
        source: qualified ? 'Theater Qualified' : 'Theater Warm-Up'
      }
    };
  }
  const details = utahDetails(lead.form, lead);
  const fields = {
    first_name: lead.name,
    phone: lead.phone,
    zip: lead.city,
    source: lead.profile.source,
    note: lead.notes,
    quote_details: details
  };
  if (lead.form === 'utah-landscape' && WHEN[lead.when]) fields.stage = WHEN[lead.when];
  return { formId: lead.profile.formId, source: lead.profile.source, fields };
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

async function kitJson(fetchImpl, key, path, body) {
  const res = await timedFetch(fetchImpl, 'https://api.kit.com/v4' + path, {
    method: 'POST',
    headers: { 'x-kit-api-key': key, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body)
  });
  let parsed = null;
  try { parsed = await res.json(); } catch (e) { parsed = null; }
  return { ok: !!(res && res.ok), status: res ? res.status : 0, body: parsed };
}

// Creates or updates the subscriber as active. Does not add them to a Kit
// form, because form 9802227 sends a confirmation email.
export async function upsertKitLead(env, lead, packed, fetchImpl = fetch) {
  const key = String((env && env.KIT_API_KEY) || '').trim();
  if (!key) {
    console.warn('KIT_API_KEY is not set; site lead was not saved to Kit');
    return { ok: false, id: '', reason: 'kit_not_configured' };
  }
  try {
    const created = await kitJson(fetchImpl, key, '/subscribers', {
      email_address: lead.email,
      first_name: lead.name,
      state: 'active',
      fields: packed.fields
    });
    const subscriber = created.body && created.body.subscriber;
    const id = subscriber && subscriber.id ? String(subscriber.id) : '';
    if (!created.ok || !id) {
      console.warn('Kit subscriber upsert failed');
      return { ok: false, id: '', reason: 'kit_upsert_failed' };
    }
    const tagName = lead.profile && lead.profile.tag;
    if (tagName) {
      const tagRes = await kitJson(fetchImpl, key, '/tags', { name: tagName });
      const tagId = tagRes.body && tagRes.body.tag && tagRes.body.tag.id;
      if (tagId) {
        const tagged = await kitJson(fetchImpl, key, '/tags/' + encodeURIComponent(tagId) + '/subscribers', {
          email_address: lead.email
        });
        if (!tagged.ok) console.warn('Kit tag apply failed');
      } else {
        console.warn('Kit tag create failed');
      }
    }
    return { ok: true, id, state: subscriber.state || '' };
  } catch (e) {
    console.warn('Kit subscriber upsert failed');
    return { ok: false, id: '', reason: 'kit_upsert_failed' };
  }
}

export async function handleSiteLead(request, env, deps = {}) {
  if (!request || request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!sameOrigin(request)) return json(403, { error: 'forbidden', message: 'The request did not go through. Try again in a moment.' });

  const limiter = deps.limiter || takeLeadAttempt;
  const fetchImpl = deps.fetch || fetch;
  const limit = limiter(clientIp(request), deps.now || Date.now());
  if (!limit.ok) return json(429, { error: 'rate_limited', message: 'Too many tries. Wait a few minutes and try again.' });

  let raw = '';
  try { raw = await request.text(); } catch (e) { raw = ''; }
  if (raw.length > MAX_BODY_CHARS) return json(400, { error: 'invalid', message: 'The request did not go through. Try again in a moment.' });
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch (e) { body = {}; }

  if (honeypotFilled(body)) return json(200, { ok: true });

  const lead = cleanSiteLead(body);
  const problem = siteLeadProblem(lead);
  if (problem) return json(400, { error: 'invalid', message: problem });

  const packed = kitFieldsFor(lead);
  const formatted = formatKitLead({
    form: packed.formId,
    eventFormId: packed.formId,
    subscriber: {
      first_name: lead.name,
      email_address: lead.email,
      fields: packed.fields
    }
  });
  if (!formatted || !formatted.lead.email) {
    return json(400, { error: 'invalid', message: 'The request did not go through. Try again in a moment.' });
  }

  const alert = await deliverLeadAlert(env || {}, formatted, fetchImpl);
  if (!alert.ok && alert.reason === 'alert_failed') {
    return json(502, { error: 'alert_failed', message: 'The request did not go through. Try again in a moment.' });
  }

  const kit = await upsertKitLead(env || {}, lead, packed, fetchImpl);
  return json(200, {
    ok: true,
    alerted: !!alert.ok,
    kit: !!kit.ok,
    reason: alert.ok ? '' : alert.reason
  });
}
