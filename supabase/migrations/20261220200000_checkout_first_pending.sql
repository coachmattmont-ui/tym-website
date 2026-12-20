-- Checkout-first: a buyer can open Stripe Checkout before a Supabase account
-- exists. pending_checkouts.owner stays empty until payment succeeds, then the
-- webhook or confirm path looks up or creates the user from the Stripe email.
-- guest_key lets a double click reuse the same open Checkout. signin_sent_at
-- keeps magic-link delivery idempotent across webhook retries and the return
-- page. No email, name, or phone is stored on this table.

alter table public.pending_checkouts
  alter column owner drop not null;

alter table public.pending_checkouts
  add column if not exists guest_key uuid;

alter table public.pending_checkouts
  add column if not exists return_origin text;

alter table public.pending_checkouts
  add column if not exists signin_sent_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'pending_checkouts_owner_or_guest'
      and conrelid = 'public.pending_checkouts'::regclass
  ) then
    alter table public.pending_checkouts
      add constraint pending_checkouts_owner_or_guest
      check (owner is not null or guest_key is not null);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'pending_checkouts_return_origin'
      and conrelid = 'public.pending_checkouts'::regclass
  ) then
    alter table public.pending_checkouts
      add constraint pending_checkouts_return_origin
      check (
        return_origin is null
        or return_origin ~ '^https://([a-z0-9-]+\.)*(tymhomes\.com|tym-website\.pages\.dev)$'
        or return_origin ~ '^http://(localhost|127\.0\.0\.1)(:[0-9]+)?$'
      );
  end if;
end $$;

drop index if exists public.pending_checkouts_one_open;
create unique index pending_checkouts_one_open
  on public.pending_checkouts (owner, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'open' and owner is not null;

create unique index if not exists pending_checkouts_one_open_guest
  on public.pending_checkouts (guest_key)
  where status = 'open' and guest_key is not null;

comment on column public.pending_checkouts.owner is
  'Supabase user for a signed-in checkout. Null until a guest payment is linked to an account.';

comment on column public.pending_checkouts.guest_key is
  'Browser-held key for an unsigned checkout. Not an account id and not an email.';

comment on column public.pending_checkouts.return_origin is
  'Allowlisted site origin that started Checkout, used for the success URL and the sign-in redirect.';

comment on column public.pending_checkouts.signin_sent_at is
  'When the post-checkout sign-in email was sent. Null until the first successful send.';
