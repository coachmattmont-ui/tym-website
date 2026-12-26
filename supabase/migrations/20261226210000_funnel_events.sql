-- Offer-funnel events for the private /funnels/ dashboard.
-- Writes still use only the existing columns: name, variant, path.
-- The events_name CHECK must allow the new names or inserts are rejected.
-- Apply on project ayvfwykxpvmmmvakhlcf (Supabase SQL editor) before expecting
-- page_view / CTA / purchase / booked rows to store. Until then /api/event
-- answers 202 and the new events are simply not stored. Nothing else breaks.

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
    'ds_cta_click',
    'page_view',
    'cta_layout_click',
    'cta_design_call_click',
    'cta_skool_click',
    'layout_purchase_completed',
    'call_booked'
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
      'ds_cta_click',
      'page_view',
      'cta_layout_click',
      'cta_design_call_click',
      'cta_skool_click',
      'layout_purchase_completed',
      'call_booked'
    )
    and (variant is null or variant in ('a', 'b'))
  );
