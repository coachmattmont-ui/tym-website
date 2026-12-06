-- Quick Quote Design Service A/B (Dec 2026): allow ds_card_view and ds_cta_click on public.events.
-- The arm (call or offer) travels in the event path as /quote-tool/?ds=call or /quote-tool/?ds=offer.
-- The variant column keeps its meaning (the tym_hp homepage cookie, a or b).
-- NOT APPLIED. Apply on project ayvfwykxpvmmmvakhlcf (Supabase SQL editor) before the quote-tool change goes live.
-- Until then /api/event answers 202 and the two new events are simply not stored. Nothing else breaks.

alter table public.events drop constraint if exists events_name;
alter table public.events add constraint events_name check (
  name in (
    'hero_cta_click',
    'secondary_link_click',
    'instant_quote_completed',
    'layout_checkout_started',
    'demo_viewed',
    'guide_started',
    'guide_step',
    'guide_completed',
    'guide_dismissed',
    'guide_restart',
    'pdf_download',
    'ds_card_view',
    'ds_cta_click'
  )
);

drop policy if exists events_insert_only on public.events;
create policy events_insert_only
  on public.events
  for insert
  to anon, authenticated
  with check (
    name in (
      'hero_cta_click',
      'secondary_link_click',
      'instant_quote_completed',
      'layout_checkout_started',
      'demo_viewed',
      'guide_started',
      'guide_step',
      'guide_completed',
      'guide_dismissed',
      'guide_restart',
      'pdf_download',
      'ds_card_view',
      'ds_cta_click'
    )
    and (variant is null or variant in ('a', 'b'))
  );
