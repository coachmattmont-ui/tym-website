import { handleQboConnect } from '../_lib/qbo.js';

// GET /api/qbo-connect?token=KIT_WEBHOOK_TOKEN
// Starts Intuit OAuth for the QuickBooks company that should post to #tym_sales.
export function onRequest(context) {
  return handleQboConnect(context.request, context.env);
}
