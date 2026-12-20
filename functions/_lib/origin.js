const PRODUCTION_HOSTS = new Set([
  'tymhomes.com',
  'www.tymhomes.com',
  'new.tymhomes.com',
  'tym-website.pages.dev'
]);

export function allowedCheckoutOrigin(raw) {
  try {
    const url = new URL(String(raw || ''));
    const host = url.hostname.toLowerCase();
    const local = host === 'localhost' || host === '127.0.0.1';
    if (local) {
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin;
      return '';
    }
    if (url.protocol !== 'https:') return '';
    if (PRODUCTION_HOSTS.has(host) || host.endsWith('.tym-website.pages.dev')) return url.origin;
    return '';
  } catch (e) {
    return '';
  }
}

export function checkoutOriginFromRequest(request) {
  try {
    return allowedCheckoutOrigin(new URL(request.url).origin);
  } catch (e) {
    return '';
  }
}

export function layoutReturnUrl(origin, projectId) {
  const base = allowedCheckoutOrigin(origin) || 'https://tymhomes.com';
  const path = '/layout-beta/';
  if (projectId) return base + path + '?project_id=' + encodeURIComponent(projectId);
  return base + path;
}

export function checkoutSuccessUrl(origin, projectId) {
  const base = allowedCheckoutOrigin(origin);
  if (!base) return '';
  return base + '/layout-beta/?checkout=success&project_id=' + encodeURIComponent(projectId) + '&session_id={CHECKOUT_SESSION_ID}';
}

export function checkoutCancelUrl(origin, projectId) {
  const base = allowedCheckoutOrigin(origin);
  if (!base) return '';
  return base + '/layout-beta/?checkout=cancel&project_id=' + encodeURIComponent(projectId);
}
