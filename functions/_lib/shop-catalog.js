// Single server-side catalog for the Smart Home Club members shop.
// Add a product by appending one object here. Checkout reads price and
// inventory from this file only — never from the browser.

export const SHOP_PRODUCTS = [
  {
    id: 'draper-onyx-204-xt1000v',
    slug: 'draper-onyx-204-xt1000v',
    title: 'Draper Onyx 204" Fixed-Frame Projector Screen',
    subtitle: 'TecVision XT1000V · 2.39:1 Widescreen · Gloss Frame',
    condition: 'Open Box · Never Installed',
    msrpCents: 580000,
    priceCents: 290000,
    quantity: 1,
    image: '/images/club-shop/draper-onyx-204.webp',
    imageAlt: 'Draper Onyx 204-inch fixed-frame projector screen installed in a home theater',
    specs: [
      '204" diagonal fixed-frame, permanently tensioned screen',
      'TecVision XT1000V matt white surface (1.0 gain, extra-wide viewing cone)',
      '4" beveled extruded aluminum frame (gloss finish — ordered matte by mistake, never installed)',
      'Original factory carton (203" long, ~104 lb)'
    ],
    fulfillmentNote: 'Free shipping included within the contiguous US. Local pickup in Herriman, UT is also available.',
    pickupLocation: 'Herriman, UT'
  },
  {
    id: 'truaudio-ghost-gpw8-7-1',
    slug: 'truaudio-ghost-gpw8-7-1',
    title: 'TruAudio Ghost GPW-8 7.1 Surround Speaker & Sub Set',
    subtitle: 'Complete 7.1 In-Wall Home Theater Package',
    condition: 'Unopened · Project Surplus',
    msrpCents: 330000,
    priceCents: 150000,
    quantity: 1,
    image: '/images/club-shop/truaudio-ghost-gpw8-7-1.webp',
    imageAlt: 'Unopened TruAudio Ghost GPW-8 in-wall speaker boxes',
    specs: [
      '(7) TruAudio Ghost GPW-8 8" 2-way in-wall speakers',
      'Paintable frameless magnetic grilles (pro custom-install series)',
      '(1) 8" home theater subwoofer',
      'All unopened in original boxes from extra project inventory'
    ],
    fulfillmentNote: 'Free shipping included within the contiguous US. Local pickup in Herriman, UT is also available.',
    pickupLocation: 'Herriman, UT'
  }
];

const BY_SLUG = new Map(SHOP_PRODUCTS.map(product => [product.slug, product]));

export function getProductBySlug(slug) {
  const key = String(slug || '').trim();
  return BY_SLUG.get(key) || null;
}

export function formatUsd(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n)) return '';
  return '$' + Math.round(n / 100).toLocaleString('en-US');
}

export function remainingQuantity(product, soldCount) {
  const qty = Math.max(0, Number(product && product.quantity) || 0);
  const sold = Math.max(0, Number(soldCount) || 0);
  return Math.max(0, qty - sold);
}

export function publicShopItem(product, soldCount) {
  const remaining = remainingQuantity(product, soldCount);
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    subtitle: product.subtitle,
    condition: product.condition,
    msrpCents: product.msrpCents,
    priceCents: product.priceCents,
    quantity: product.quantity,
    remaining,
    sold: remaining <= 0,
    image: product.image,
    imageAlt: product.imageAlt || product.title,
    specs: Array.isArray(product.specs) ? product.specs.slice() : [],
    fulfillmentNote: product.fulfillmentNote,
    pickupLocation: product.pickupLocation
  };
}
