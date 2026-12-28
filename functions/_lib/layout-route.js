export function layoutRedirect(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === '/layout-beta' || path === '/layout-beta/') {
    const dest = new URL('/layout/', url.origin);
    dest.search = url.search;
    return Response.redirect(dest.toString(), 301);
  }
  if (path.startsWith('/layout-beta/')) {
    const dest = new URL('/layout/' + path.slice('/layout-beta/'.length), url.origin);
    dest.search = url.search;
    return Response.redirect(dest.toString(), 301);
  }
  return null;
}
