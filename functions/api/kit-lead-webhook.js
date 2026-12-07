import { handleKitLead } from '../_lib/kit-lead.js';

// POST /api/kit-lead-webhook?token=KIT_WEBHOOK_TOKEN&form=FORM_ID
// Kit calls this on subscriber.form_subscribe. One webhook per form.
export function onRequest(context) {
  return handleKitLead(context.request, context.env);
}
