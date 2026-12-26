-- Club shop orders. Pages Functions read and write with the service role.
-- If this table is not applied yet, /api/shop-items falls back to catalog quantity.

create table if not exists public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  slug text not null,
  quantity integer not null default 1,
  stripe_session_id text unique,
  fulfillment text,
  amount_cents integer,
  customer_email text,
  customer_phone text,
  customer_name text,
  constraint shop_orders_quantity check (quantity > 0),
  constraint shop_orders_fulfillment check (fulfillment is null or fulfillment in ('pickup', 'ship'))
);

comment on table public.shop_orders is
  'Paid Smart Home Club shop orders. Used to mark one-off items sold.';

create index if not exists shop_orders_slug_idx on public.shop_orders (slug);

alter table public.shop_orders enable row level security;

revoke all on table public.shop_orders from public, anon, authenticated;
