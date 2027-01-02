/* Lightweight offer-funnel tracking. Posts to /api/event. */
(function () {
  var ENDPOINT = '/api/event';

  function variant() {
    var match = document.cookie.match(/(?:^|; )tym_hp=(a|b)(?:;|$)/);
    return match ? match[1] : '';
  }

  function pathNow() {
    var path = location.pathname || '/';
    if (path.length > 1 && path.charAt(path.length - 1) !== '/' && path.indexOf('.') === -1) path += '/';
    return path.slice(0, 180);
  }

  function send(name, path) {
    if (!name) return;
    var payload = { name: name, variant: variant(), path: (path || pathNow()).slice(0, 180) };
    var body = JSON.stringify(payload);
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }));
        return;
      }
    } catch (e) {}
    try {
      fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: body,
        keepalive: true
      }).catch(function () {});
    } catch (e) {}
  }

  function once(key, name, path) {
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch (e) {}
    send(name, path);
  }

  function hrefOf(el) {
    if (!el) return '';
    var href = el.getAttribute('href') || el.href || '';
    return String(href);
  }

  function absUrl(href) {
    try { return new URL(href, location.href); } catch (e) { return null; }
  }

  function isLayoutHref(href) {
    var url = absUrl(href);
    if (!url) return false;
    if (url.origin !== location.origin) return false;
    var path = url.pathname || '';
    return path === '/layout' || path === '/layout/' || path.indexOf('/layout/') === 0
      || path === '/layout-beta' || path === '/layout-beta/' || path.indexOf('/layout-beta/') === 0;
  }

  function isCallHref(href) {
    return /calendly\.com\/smartdesigns\/design-service-call/i.test(href);
  }

  function isSkoolHref(href) {
    return /skool\.com\/smarthomeclub/i.test(href);
  }

  function isPrewirePdf(href) {
    var url = absUrl(href);
    var path = url ? url.pathname : href;
    return /\/downloads\/(?:prewire-quick-guide[^/]*|smart-home-prewire-checklist)\.pdf$/i.test(path);
  }

  window.tymFunnelTrack = send;

  once('tym_pv:' + pathNow(), 'page_view', pathNow());

  if (pathNow() === '/call-booked/') {
    once('tym_call_booked', 'call_booked', '/call-booked/');
  }

  document.addEventListener('click', function (event) {
    var el = event.target && event.target.closest ? event.target.closest('a,button') : null;
    if (!el) return;
    var href = hrefOf(el);
    if (el.tagName === 'A' && href) {
      if (isLayoutHref(href)) send('cta_layout_click');
      else if (isCallHref(href)) send('cta_design_call_click');
      else if (isSkoolHref(href)) send('cta_skool_click');
      if (isPrewirePdf(href)) send('pdf_download');
    }
  }, true);
})();
