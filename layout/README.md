# Layout Tool: account save and single-use editing

The Layout Tool at `/layout/` does not open until a project is purchased. There is no free design mode. Instant Quote (`/quote-tool/`) stays free. At the end of that quote, a card links to the Layout Tool with the room names and a good or better starting point. It does not send prices or dealer cost.

The shareable buy URL is `/layout/buy`. It lands on `/layout/?buy=1` and keeps any `rooms` and `tier` query. Promo pages can use either URL. The old `/layout-beta/` path 301s to `/layout/` and keeps the query string.

One payment unlocks **one project**, including every floor and page in it:

- Save it to the account and open it on any device.
- Edit it for 30 days.
- Export the priced quote.

After 30 days the project stays in the account and can be viewed, but edits are rejected in the page and in the database. Paying again opens another 30 days and reprices every line from the current list-price catalog. The catalog in `layout/index.html` is list price only. Dealer cost is not stored and is not shown.

A later dealer subscription can grant access by inserting `entitlements.kind = 'subscription'` and setting `projects.edit_until`. That billing is not built here.

If the environment variables below are missing, the page shows the purchase screen and the plan stays locked.

## Environment variables

Set these on the Cloudflare Pages project (Production and Preview). Mark the three secrets as encrypted. Do not commit them.

| Name | Where it is used | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | Pages Function `/api/config` and server calls | `https://YOUR_PROJECT.supabase.co` |
| `SUPABASE_ANON_KEY` | Returned to the browser by `/api/config` | Public anon key. Row level security limits what it can read. |
| `SUPABASE_SERVICE_ROLE_KEY` | Checkout and the Stripe webhook only | Secret. Bypasses row level security. Never put it in the page. |
| `STRIPE_SECRET_KEY` | Checkout and payment confirm | Test mode: `sk_test_...` |
| `STRIPE_WEBHOOK_SECRET` | `POST /api/stripe-webhook` | Signing secret, `whsec_...` |
| `YT_SINGLE_USE_PRICE_CENTS` | Checkout amount | Optional. Whole cents. Default **2900** ($29.00). Use `1500` for $15 or `5000` for $50. No code change. |
| `YT_TEST_ACCESS_CODE` | `POST /api/test-access` only | Optional encrypted secret. If unset, access codes are disabled. Never put this value in the page, a commit, or a pull request. |
| `YT_LEAD_WEBHOOK_URL` | `POST /api/lead` | Optional https URL. A quote call request is forwarded here. If unset, the form says scheduling is not connected. |
| `YT_SCHEDULING_URL` | `POST /api/lead` response | Optional https URL. Overrides the default booking page, `https://calendly.com/smartdesigns/dealer-designs`. The page opens in a new tab with the name, email, and a short quote total. |
| `QUO_SALES_WEBHOOK_URL` | Stripe webhook, confirm, checkout reuse | Optional encrypted HTTPS Quo SMS webhook. Used with `QUO_SALES_WEBHOOK_SECRET`. On the first grant of a paid session it POSTs JSON (plain-text `text` plus structured sale fields) with `Authorization: Bearer <secret>`. |
| `QUO_SALES_WEBHOOK_SECRET` | Same three paths | Optional encrypted Bearer secret for the Quo sales webhook. Both Quo settings must be present; otherwise the sale alert falls back to Slack. |
| `YT_SALES_WEBHOOK_URL` | Same three paths | Optional encrypted Slack incoming webhook URL (#tym_layout). Used when the Quo pair is unset. On the first grant of a paid session it posts the buyer name, item, and price, plus email and phone when Stripe has them. Replays and the confirm backup do not post twice. A Quo or Slack failure never fails checkout. |
| `KIT_API_KEY` | Same three paths | Optional encrypted Kit API key (v4). On the first grant it adds the buyer to Kit and tags them `layout-tool-purchaser` (the tag is created if missing). It does not enroll anyone in a sequence or form. If unset, the Kit step is skipped. Name and email are sent to Slack and Kit only. They are still not stored in Supabase. |

`/api/config` is public. It returns the Supabase URL, the anon key, whether payments are configured, the price in cents, and `editDays` (30). It does not return the service role key, the Stripe secret, or the webhook secret.

## Supabase

1. Create a project. Authentication, Email, enable email sign-in. Magic link is enough. Leave phone off.
2. Authentication, URL configuration. Add every origin the tool is opened from, with path `/layout/`. Include production (`https://tymhomes.com/layout/` and `https://www.tymhomes.com/layout/`), the Pages preview URL, and `http://localhost:8788/layout/` if you use Wrangler locally. Keep the old `/layout-beta/` URLs in that allow-list until in-flight magic-link emails expire; those requests 301 to `/layout/` and keep the query. Magic-link redirects after checkout use the `/layout/` path, with `project_id` on the query.
3. Open the SQL editor and run, in order: `supabase/migrations/20261125120000_layout_projects.sql`, `20261125130000_layout_projects_function_search_path.sql`, `20261126160000_plan_pdf_storage_policies.sql`, and `20261126180000_plan_pdf_upsert_rls.sql`. The last one is what lets a second save replace the floor plan without a row-level security error.
4. Copy the project URL, anon key, and service role key into the Pages variables above.

The migration also creates `pending_checkouts` for an in-flight Stripe session. That is not a project. A second click while one is open returns the same Checkout URL. The project row is inserted only when the payment is paid, together with the entitlement.

Run `supabase/migrations/20261220200000_checkout_first_pending.sql` before deploying checkout-first. It lets `pending_checkouts.owner` stay empty until Stripe reports the payment, then the webhook or confirm path looks up or creates the buyer from the Checkout email.

The migration creates:

- `projects`: owner, name, layout JSON (schema v2), `edit_until`, plan PDF path, timestamps. No phone, address, or customer name column. The only account identity is the Supabase email.
- `entitlements`: one row per grant. `kind` is `single_use` today. `subscription` is allowed and unused. `stripe_session_id` is unique so a repeated webhook does not add a second 30 days.
- Row level security: a signed-in user can read only their rows. They can update a project only while `edit_until` is in the future. They cannot change `owner` or `edit_until`. They cannot insert or delete projects. Projects are kept.
- Private Storage bucket `plan-pdfs`. Read is limited to the owner's folder. Upload and replace require an open edit window. Files are `{user id}/{project id}.pdf`, up to 20 MB.

Prices are not a column. On open, the page resolves each device to the current catalog key and drops any stored price, dealer, or `fr` field.

## Stripe (test mode)

1. Use a test-mode secret key (`sk_test_...`). There is no live key yet.
2. Webhook endpoint: `https://YOUR_PAGES_HOST/api/stripe-webhook`
   - Event: `checkout.session.completed`
   - The function checks the `Stripe-Signature` header. A bad signature is rejected.
3. Put that endpoint's signing secret in `STRIPE_WEBHOOK_SECRET`.
4. Card for a test purchase: `4242 4242 4242 4242`, any future date, any CVC, any ZIP. Do not collect a shipping address. Stripe emails the receipt to the account email. That email is not copied into `projects` or `entitlements`.

Checkout uses `price_data`, so you do not create a Price in the Dashboard. Change `YT_SINGLE_USE_PRICE_CENTS` and redeploy the Pages env (no repo change) to try another amount.

Flow:

1. `POST /api/checkout` starts Stripe Checkout. A signed-in buyer is linked to that account. An unsigned buyer does not sign in first. Stripe collects the email. No project row is written yet. If this buyer already has an open Checkout for the same purpose, that URL is returned instead of a second charge.
2. `checkout.session.completed` with `payment_status = paid` looks up or creates the Supabase user from the Checkout email, creates the project (room names and good or better only, when the quote sent them), writes one `single_use` entitlement, sets `edit_until` to now + 30 days, and emails a sign-in link.
3. The return URL calls `POST /api/checkout/confirm`, which reads the Checkout Session from Stripe and applies the same grant if the webhook has not landed yet. Confirm does not require a signed-in session. A second call with the same session does not extend the window again or send a second first-time email. `POST /api/checkout/resend` can send another sign-in link.
4. A signed-in buyer whose account matches the payment opens the project. Everyone else sees the payment confirmation and uses the emailed link. Uploads are allowed only while `edit_until` is still ahead.

While a window is already open, Checkout is not started again. Paying after it expires sets a new `edit_until` of now + 30 days (the later of the old timestamp and the new one, so a replay cannot shorten it).

Local Wrangler check, from the repo root, with a gitignored `.dev.vars` file holding the same variable names:

```bash
npx wrangler pages dev . --port 8788
```

Server logic without Stripe or Supabase:

```bash
node --test functions/_lib/billing.test.mjs
```

## What the client sees

- With no purchase, the page is a purchase screen: one project, every floor, 30 days of editing, kept to view, pay again to edit, and the price from `YT_SINGLE_USE_PRICE_CENTS`.
- **Have an access code?** checks `YT_TEST_ACCESS_CODE` on the server. A match opens a new 30-day project the same way a payment does, with entitlement `source` `test_code`. Tries are limited. If Supabase is not configured, the same code opens **Test mode** in this browser instead (localStorage and IndexedDB), still for 30 days. The code is not stored in the browser.
- On a Cloudflare Pages preview only, `/layout/?preview_unlock=1` asks the server to open that same Test mode. The server allows it only when `CF_PAGES` is set, `CF_PAGES_BRANCH` is not `main`, and the host is a `*.tym-website.pages.dev` preview. Production hosts ignore it and keep the purchase screen.
- **Start My Layout** opens Stripe Checkout. Sign-in is not required first. After payment, the buyer gets an email link and can resend it from the confirmation screen. Existing accounts can still sign in from that screen.
- Checkout success, cancel, and sign-in redirects stay on the same host the buyer used, including `tymhomes.com` and `www.tymhomes.com`. `/layout/` is the canonical tool URL. `/layout/buy` lands on `/layout/?buy=1`. `/layout-beta` and `/layout-beta/` 301 to `/layout/` and keep the query string.
- An open edit window goes straight into the tool. An expired project opens view only, with **Unlock editing**.
- The priced quote download is available during the open window.
- The old preview password no longer blocks the page. Payment is the gate.
