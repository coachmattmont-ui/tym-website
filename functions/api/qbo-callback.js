import { handleQboCallback } from '../_lib/qbo.js';

// GET /api/qbo-callback
// Intuit redirects the browser here. The state value from /api/qbo-connect is the check.
export function onRequest(context) {
  return handleQboCallback(context.request, context.env);
}
