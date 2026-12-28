const BETA_PATHS = new Set(['/layout-beta', '/layout-beta/']);

export function layoutRedirect(request) {
  const url = new URL(request.url);
  if (!BETA_PATHS.has(url.pathname)) return null;
  const dest = new URL('/layout/', url.origin);
  dest.search = url.search;
  return Response.redirect(dest.toString(), 301);
}
