/* Shared GA4 lead and contact tracking. Never send form field values to Analytics. */
(function () {
  if (window.tymTrackLead) return;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function () { window.dataLayer.push(arguments); };
  }

  var host = location.hostname;
  var path = location.pathname;
  var query = new URLSearchParams(location.search);
  var internal = host !== 'tymhomes.com' && host !== 'www.tymhomes.com';
  if (/^\/(content|funnels|funnels-m9k4x7)(\/|$)/.test(path)) internal = true;

  try {
    var flag = query.get('tym_internal');
    if (flag === '1' || flag === '0') {
      var domain = (host === 'tymhomes.com' || host === 'www.tymhomes.com') ? '; Domain=tymhomes.com; Secure' : '';
      document.cookie = 'tym_internal=' + (flag === '1' ? '1' : '') + '; Path=/; SameSite=Lax; Max-Age=' + (flag === '1' ? '31536000' : '0') + domain;
      if (flag === '1') internal = true;
    } else if (/(?:^|;\s*)tym_internal=1(?:;|$)/.test(document.cookie)) {
      internal = true;
    }
  } catch (e) {}

  var privateParams = /^(name|first_name|last_name|email|email_address|phone|phone_number|token|mcp_token|preview_unlock|access_token|refresh_token|password|session_id)$/i;
  function cleanUrl(value) {
    if (!value) return value;
    try {
      var url = new URL(value);
      var changed = false;
      Array.from(url.searchParams.keys()).forEach(function (key) {
        if (privateParams.test(key)) {
          url.searchParams.delete(key);
          changed = true;
        }
      });
      return changed ? url.toString() : value;
    } catch (e) {
      return value;
    }
  }

  var defaults = {};
  if (internal) defaults.traffic_type = 'internal';
  var current = location.href;
  var cleanCurrent = cleanUrl(current);
  var cleanReferrer = cleanUrl(document.referrer);
  if (cleanCurrent !== current) defaults.page_location = cleanCurrent;
  if (cleanReferrer !== document.referrer) defaults.page_referrer = cleanReferrer;
  if (Object.keys(defaults).length) window.gtag('set', defaults);

  // Layout checkout redirects immediately; count the destination page only.
  if (/^\/layout\/buy\/?$/.test(path)) window.gtag('set', { send_page_view: false });

  function send(name, params) {
    try {
      if (typeof window.gtag !== 'function') return;
      params.page = location.pathname;
      params.transport_type = 'beacon';
      if (internal) params.traffic_type = 'internal';
      window.gtag('event', name, params);
    } catch (e) {}
  }

  window.tymTrackLead = function (formName, leadType) {
    send('generate_lead', { form_name: formName, lead_type: leadType || 'sales' });
  };

  document.addEventListener('click', function (e) {
    var target = e.target;
    if (target && target.nodeType !== 1) target = target.parentElement;
    var link = target && target.closest ? target.closest('a[href]') : null;
    if (!link) return;
    var href = (link.getAttribute('href') || '').trim();
    if (/^tel:/i.test(href)) send('phone_click', {});
    else if (/^sms:/i.test(href)) send('text_click', {});
  }, true);

  // These two guide forms post directly to Kit, which hosts the resulting page.
  // The browser can only observe that a valid form was submitted.
  window.addEventListener('submit', function (e) {
    var form = e.target;
    if (e.defaultPrevented || !form || !form.getAttribute) return;
    var action = form.getAttribute('action') || '';
    if (/^https:\/\/app\.kit\.com\/forms\/9445280\/subscriptions\/?$/.test(action)) {
      window.tymTrackLead('free_bundle', 'download');
    }
  });
})();
