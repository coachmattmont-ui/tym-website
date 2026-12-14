// Launch contact address. Change this one line when the public mailbox changes.
// HTML pages use the __TYM_EMAIL__ token; Pages fills it in before the response.
export const TYM_EMAIL = 'design@tymhomes.com';

export function applyContactEmail(html) {
  if (typeof html !== 'string' || !html.includes('__TYM_EMAIL__')) return html;
  return html.replaceAll('__TYM_EMAIL__', TYM_EMAIL);
}
