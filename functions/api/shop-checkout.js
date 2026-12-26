import { handleShopCheckout } from '../_lib/shop.js';

export function onRequestPost(context) {
  return handleShopCheckout(context.request, context.env || {});
}
