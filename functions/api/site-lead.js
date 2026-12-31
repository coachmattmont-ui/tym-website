import { handleSiteLead } from '../_lib/site-lead.js';

// POST /api/site-lead
// Utah theater, Utah landscape, and /theater-quote/ post here. The function
// alerts Quo or Slack, then upserts an active Kit subscriber.
export function onRequestPost(context) {
  return handleSiteLead(context.request, context.env || {});
}
