import { handleShopItems } from '../_lib/shop.js';

export function onRequestGet(context) {
  return handleShopItems(context.request, context.env || {});
}
