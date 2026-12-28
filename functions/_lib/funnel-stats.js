const PAGE = 1000;
const MAX_PAGES = 50;

export const FUNNEL_RANGES = ['today', '7d', '30d', 'all'];

export function cleanRange(value) {
  return FUNNEL_RANGES.includes(value) ? value : '30d';
}

function denverParts(ms) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const parts = {};
  for (const part of fmt.formatToParts(new Date(ms))) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return parts;
}

export function denverMidnightMs(now = Date.now()) {
  const today = denverParts(now);
  const stamp = today.year + '-' + today.month + '-' + today.day;
  let guess = Date.parse(stamp + 'T07:00:00.000Z');
  for (let i = 0; i < 6; i++) {
    const parts = denverParts(guess);
    const day = parts.year + '-' + parts.month + '-' + parts.day;
    const minutes = Number(parts.hour) * 60 + Number(parts.minute);
    if (day === stamp && minutes === 0 && Number(parts.second) === 0) return guess;
    if (day > stamp || (day === stamp && minutes > 0)) guess -= Math.max(minutes, 1) * 60 * 1000;
    else guess += 60 * 60 * 1000;
  }
  return guess;
}

export function rangeStartIso(range, now = Date.now()) {
  const key = cleanRange(range);
  if (key === 'all') return null;
  if (key === 'today') return new Date(denverMidnightMs(now)).toISOString();
  const days = key === '7d' ? 7 : 30;
  return new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
}

export function pathOnly(path) {
  const raw = typeof path === 'string' ? path : '';
  const cut = raw.split('?')[0].split('#')[0];
  if (!cut) return '';
  if (cut.length > 1 && cut.endsWith('/')) return cut;
  if (cut === '/') return '/';
  return cut + (cut.includes('.') ? '' : '/');
}

function pathIs(path, prefixes) {
  const clean = pathOnly(path);
  return prefixes.some((prefix) => {
    const want = pathOnly(prefix);
    return clean === want;
  });
}

function pct(part, whole) {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

function step(label, count, prev, first) {
  return {
    label,
    count,
    stepPct: prev == null ? 100 : pct(count, prev),
    overallPct: pct(count, first)
  };
}

function countWhere(rows, pred) {
  let n = 0;
  for (const row of rows) if (pred(row)) n += 1;
  return n;
}

// Keep /layout-beta/ so historical funnel events still count after the canonical move.
const LAYOUT_PATHS = ['/layout/', '/layout-beta/', '/layout/buy/'];
const CALL_PATHS = ['/work-with-us/', '/design-service/', '/theater/', '/home-theater-surround-sound/dolby-atmos/'];
const PREWIRE_PATHS = ['/learn/what-to-prewire-smart-home/', '/guides/'];
const QUOTE_PATHS = ['/quote-tool/'];

function isPageView(row, paths) {
  return row && row.name === 'page_view' && pathIs(row.path, paths);
}

export function aggregateFunnels(rows) {
  const list = Array.isArray(rows) ? rows : [];

  const layoutViews = countWhere(list, (row) => isPageView(row, LAYOUT_PATHS));
  const layoutClicks = countWhere(list, (row) => row.name === 'layout_checkout_started' || row.name === 'cta_layout_click');
  const layoutBought = countWhere(list, (row) => row.name === 'layout_purchase_completed');

  const callViews = countWhere(list, (row) => isPageView(row, CALL_PATHS));
  const callClicks = countWhere(list, (row) => row.name === 'cta_design_call_click' || row.name === 'ds_cta_click');
  const callBooked = countWhere(list, (row) => row.name === 'call_booked');

  const prewireViews = countWhere(list, (row) => isPageView(row, PREWIRE_PATHS));
  const prewirePdfs = countWhere(list, (row) => {
    if (row.name !== 'pdf_download') return false;
    const path = String(row.path || '');
    return pathIs(path, PREWIRE_PATHS) || path.includes('prewire-quick-guide');
  });
  const prewireOffers = countWhere(list, (row) => {
    if (!pathIs(row.path, PREWIRE_PATHS)) return false;
    return row.name === 'cta_layout_click' || row.name === 'cta_design_call_click' || row.name === 'cta_skool_click';
  });

  const quoteViews = countWhere(list, (row) => isPageView(row, QUOTE_PATHS));
  const quoteDone = countWhere(list, (row) => row.name === 'instant_quote_completed');

  const funnels = [
    {
      id: 'layout',
      title: '$29 Layout Tool',
      steps: [
        step('Views', layoutViews, null, layoutViews),
        step('Checkout clicks', layoutClicks, layoutViews, layoutViews),
        step('Bought', layoutBought, layoutClicks, layoutViews)
      ]
    },
    {
      id: 'call',
      title: '$150 Design Call',
      steps: [
        step('Views', callViews, null, callViews),
        step('Calendly clicks', callClicks, callViews, callViews),
        step('Booked', callBooked, callClicks, callViews)
      ]
    },
    {
      id: 'prewire',
      title: '2027 Prewire Post & Guide',
      steps: [
        step('Views', prewireViews, null, prewireViews),
        step('PDF downloads', prewirePdfs, prewireViews, prewireViews),
        step('Offer clicks', prewireOffers, prewirePdfs, prewireViews)
      ]
    },
    {
      id: 'quote',
      title: 'Instant Quote',
      steps: [
        step('Views', quoteViews, null, quoteViews),
        step('Completed', quoteDone, quoteViews, quoteViews)
      ]
    }
  ];

  const pageCounts = new Map();
  const clickCounts = new Map();
  for (const row of list) {
    if (!row || !row.name) continue;
    if (row.name === 'page_view') {
      const path = pathOnly(row.path) || '(unknown)';
      pageCounts.set(path, (pageCounts.get(path) || 0) + 1);
    } else {
      clickCounts.set(row.name, (clickCounts.get(row.name) || 0) + 1);
    }
  }

  const topPages = [...pageCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([path, count]) => ({ path, count }));
  const topClicks = [...clickCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([name, count]) => ({ name, count }));

  return {
    totalEvents: list.length,
    funnels,
    topPages,
    topClicks
  };
}

export async function fetchEvents(env, { startIso, fetchImpl = fetch } = {}) {
  const url = String((env && env.SUPABASE_URL) || '').replace(/\/$/, '');
  const key = env && env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { ok: false, rows: [], error: 'not_configured' };

  const rows = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE;
    const to = from + PAGE - 1;
    let query = url + '/rest/v1/events?select=name,path,created_at&order=created_at.asc';
    if (startIso) query += '&created_at=gte.' + encodeURIComponent(startIso);
    const res = await fetchImpl(query, {
      headers: {
        apikey: key,
        authorization: 'Bearer ' + key,
        Range: from + '-' + to,
        Prefer: 'count=exact'
      }
    });
    if (!res.ok) return { ok: false, rows, error: 'query_failed', status: res.status };
    let batch = [];
    try { batch = await res.json(); } catch (e) { batch = []; }
    if (!Array.isArray(batch)) batch = [];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return { ok: true, rows };
}

export async function buildFunnelStats(env, range, deps = {}) {
  const now = deps.now || Date.now();
  const clean = cleanRange(range);
  const startIso = rangeStartIso(clean, now);
  const fetched = await fetchEvents(env, { startIso, fetchImpl: deps.fetch || fetch });
  const stats = aggregateFunnels(fetched.rows);
  return {
    ok: fetched.ok,
    range: clean,
    start: startIso,
    timezone: 'America/Denver',
    stored: fetched.ok,
    error: fetched.error || null,
    ...stats
  };
}
