import { handleQboWebhook } from '../_lib/qbo.js';

// POST /api/qbo-webhook
// Intuit payment notifications. The signature is checked, then the work runs after the 200.
export function onRequest(context) {
  return handleQboWebhook(context.request, context.env, context);
}
