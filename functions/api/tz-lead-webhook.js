import { handleTzLead } from '../_lib/kit-lead.js';

// POST /api/tz-lead-webhook?token=KIT_WEBHOOK_TOKEN&form=FORM_ID
// Training Zone Kit account. One webhook per form. Posts to #tz_leads.
export function onRequest(context) {
  return handleTzLead(context.request, context.env);
}
