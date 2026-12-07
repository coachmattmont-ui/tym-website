# Kit form leads to Slack #tym_leads

`POST /api/kit-lead-webhook` replaces the Zapier zap that posted every new Kit subscriber as `NEW $10k THEATER LEADS FORM SUBMISSION`.

Layout Tool buyers are created in Kit by the Stripe webhook (`KIT_API_KEY`, tag `layout-tool-purchaser`). That path does not submit a form, so it does not call this endpoint. Turn off the Zapier zap that listens for every new subscriber. If it stays on, those buyers keep landing in #tym_leads as theater leads.

## Environment variables

Set these on the Cloudflare Pages project for Production and Preview. Encrypt them. Do not commit the values.

| Name | Required | Notes |
| --- | --- | --- |
| `KIT_WEBHOOK_TOKEN` | Yes | Shared secret. Kit does not sign webhooks. The function compares the `token` query param to this value and returns 401 otherwise. |
| `SLACK_LEADS_WEBHOOK_URL` | Yes, when you want posts | Slack incoming webhook for #tym_leads. This is not set yet. Until it is, the function returns 200 and logs a warning. It does not throw. |
| `KIT_API_KEY` | Already used | Same v4 key as the Layout Tool sale alert. Used only when a form webhook arrives without custom fields. |

Optional KV binding `KIT_LEADS`: a successful post is remembered for 15 minutes so a Kit retry does not post twice. If that name is not bound, the function uses another KV namespace already on the Pages project. Nothing in the repo binds one today. If there is no KV namespace, dedupe is skipped.

A Slack outage returns 502 so Kit retries. A retry after a post that succeeded is 200.

## Kit webhook setup

Create one webhook per form. Do not use a "new subscriber" event.

- Event: `subscriber.form_subscribe`
- `form_id`: the id in the table below
- Target URL (no real token):

`https://tymhomes.com/api/kit-lead-webhook?token=<KIT_WEBHOOK_TOKEN>&form=<form_id>`

| form_id | `form` value | Label | Page |
| --- | --- | --- | --- |
| `9802203` | `9802203` | Theater quote (qualified) | https://tymhomes.com/theater-quote/ |
| `9802227` | `9802227` | Theater warm-up. The same form is used by the not-a-fit quote request; `source` = `Quote Request` posts as a quote request, not a theater lead. | https://tymhomes.com/theater-quote/ and https://tymhomes.com/not-a-fit/ |
| `10094626` | `10094626` | Quote Tool / YourTech Estimate | https://tymhomes.com/quote-tool/ |
| `9445280` | `9445280` | Free guides and wiring bundle | https://tymhomes.com/guides/ and https://tymhomes.com/free-bundle/ |
| `9860945` | `9860945` | Aetherion Max package order | https://tymhomes.com/packages/aetherion-max/ |

`form=theater` is accepted for the two theater forms. `form=estimate` is accepted for the Quote Tool. Prefer the numeric `form_id` so each webhook is pinned to one form.

Theater budgets in Slack use Matt's tiers: Under $10k, $10–25k, and $25k+. The form stores `under-10k`, `10-25k`, `25-50k`, and `50k-plus`. The header shows the tier. `$25–50k` and `$50k+` stay on the budget line under the $25k+ header.

If Kit's webhook screen only offers the newer event name, use `subscriber.subscribed_to_form`. This endpoint accepts that delivery too. Still use one target URL per form id.

## Training Zone

Training Zone is a separate Kit account (2733482). Its forms post to Slack #tz_leads, not #tym_leads. The endpoint checks the same `KIT_WEBHOOK_TOKEN`. It does not call the Kit API, so it does not use `KIT_API_KEY` (that key is the Tym account). Custom fields are read from the webhook payload.

| Name | Required | Notes |
| --- | --- | --- |
| `SLACK_TZ_LEADS_WEBHOOK_URL` | Yes, when you want posts | Slack incoming webhook for #tz_leads. Encrypt it. If it is unset, `POST /api/tz-lead-webhook` returns 200 with `reason: slack_not_configured` and does not throw. |

Create one webhook per form. Event: `subscriber.form_subscribe`. Target URL (no real token):

`https://tymhomes.com/api/tz-lead-webhook?token=<KIT_WEBHOOK_TOKEN>&form=<form_id>`

| form_id | Header |
| --- | --- |
| `9699907` | `:clipboard: New Lead - 90 Day Shot Program` |
| `9866441` | `New Lead - Shot Camp` |
| `9451557` | `New Academy phone call request` |
| `9451552` | `New Academy waiting list signup` |

Any other form id uses the header `New Training Zone signup`.

The Slack text is Name (`first_name`), Email, and whichever of these payload fields are set: `phone_number` (Phone), `athlete_s_name` (Athlete's Name), `parents_name` (Parents Name), `athlete_s_grade` (Athlete's Grade), `sport_of_interest` (Sport of Interest), `best_time_to_call` (Best Time to Call). The last line is the form name. A 90 Day Shot Program signup with the original Zapier fields reads Name, Email, Phone, Athlete's Grade, Best Time to Call, and Form.

If Kit's webhook screen only offers `subscriber.subscribed_to_form`, use that. This endpoint accepts it. Still use one target URL per form id.
