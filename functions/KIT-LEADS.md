# Kit form leads

`POST /api/site-lead` is the browser path for `/utah/home-theater-installation/`, `/utah/landscape-speakers/`, and `/theater-quote/`. Those pages used to POST Kit forms from the browser. Form `9802227` uses double opt-in, so a signup stayed unconfirmed and `subscriber.form_subscribe` did not fire. The site function alerts Quo or Slack first, then upserts an active Kit subscriber with `KIT_API_KEY`. It does not add the person to the Kit form, so Kit sends no confirmation email. A Kit failure does not block the alert or the on-page success state. Kit form double opt-in can only be changed in the Kit form builder, under Confirmation Email. The v4 API has no form-settings update.

`POST /api/kit-lead-webhook` replaces the Zapier zap that posted every new Kit subscriber as `NEW $10k THEATER LEADS FORM SUBMISSION`. Quote Tool, guides, the wiring bundle, Aetherion Max, and `/not-a-fit/` still use Kit forms and this webhook.

When `QUO_FOLLOWUP_WEBHOOK_URL` and `QUO_FOLLOWUP_WEBHOOK_SECRET` are both set, follow-up leads POST JSON to that Quo SMS webhook with `Authorization: Bearer <QUO_FOLLOWUP_WEBHOOK_SECRET>`. If either Quo setting is missing, the function falls back to the Slack incoming webhook `SLACK_LEADS_WEBHOOK_URL` (#tym_leads).

Free download signups never send an alert: guides (`10294616`) and the prewire/wiring bundle (`9445280`). Theater quote, theater warm-up, Quote Tool, and Aetherion Max package orders do.

Layout Tool buyers are created in Kit by the Stripe webhook (`KIT_API_KEY`, tag `layout-tool-purchaser`). That path does not submit a form, so it does not call this endpoint. Turn off the Zapier zap that listens for every new subscriber. If it stays on, those buyers keep landing in #tym_leads as theater leads.

## Environment variables

Set these on the Cloudflare Pages project for Production and Preview. Encrypt them. Do not commit the values.

| Name | Required | Notes |
| --- | --- | --- |
| `KIT_WEBHOOK_TOKEN` | Yes | Shared secret. Kit does not sign webhooks. The function compares the `token` query param to this value and returns 401 otherwise. |
| `QUO_FOLLOWUP_WEBHOOK_URL` | Preferred | HTTPS Quo SMS webhook for Tym follow-up leads. Used only when `QUO_FOLLOWUP_WEBHOOK_SECRET` is also set. |
| `QUO_FOLLOWUP_WEBHOOK_SECRET` | Preferred | Bearer secret for the Quo follow-up webhook. Both Quo settings must be present or the function uses Slack. |
| `SLACK_LEADS_WEBHOOK_URL` | Fallback | Slack incoming webhook for #tym_leads. Used when the Quo pair is unset. If neither Quo nor Slack is configured, the function returns 200 and logs a warning. It does not throw. |
| `KIT_API_KEY` | Already used | Same v4 key as the Layout Tool sale alert. Used only when a form webhook arrives without custom fields. |

Optional KV binding `KIT_LEADS`: a successful post is remembered for 15 minutes so a Kit retry does not post twice. If that name is not bound, the function uses another KV namespace already on the Pages project. Nothing in the repo binds one today. If there is no KV namespace, dedupe is skipped.

A Quo or Slack outage returns 502 so Kit retries. A retry after a post that succeeded is 200.

## Kit webhook setup

Create one webhook per form. Do not use a "new subscriber" event.

- Event: `subscriber.form_subscribe`
- `form_id`: the id in the table below
- Target URL (no real token):

`https://tymhomes.com/api/kit-lead-webhook?token=<KIT_WEBHOOK_TOKEN>&form=<form_id>`

| form_id | `form` value | Label | Page |
| --- | --- | --- | --- |
| `9802203` | `9802203` | Theater quote (qualified) | https://tymhomes.com/theater-quote/ |
| `9802227` | `9802227` | Theater warm-up. The same form is used by the not-a-fit quote request; `source` = `Quote Request` posts as a quote request, not a theater lead. `source` = `Utah Home Theater Installation` posts as a Utah home theater lead. `source` = `Utah landscape speakers` posts as a Utah landscape speakers lead. | https://tymhomes.com/theater-quote/, https://tymhomes.com/not-a-fit/, https://tymhomes.com/utah/home-theater-installation/, and https://tymhomes.com/utah/landscape-speakers/ |
| `10094626` | `10094626` | Quote Tool / YourTech Estimate. Optional phone posts as `fields[phone]`. Add the existing Phone custom field to this form so Kit stores it. | https://tymhomes.com/quote-tool/ |
| `10294616` | `10294616` | Free guides download. The webhook may still arrive; this endpoint ignores it and does not alert. | https://tymhomes.com/guides/ |
| `9445280` | `9445280` | Prewire checklist and wiring bundle. The webhook may still arrive; this endpoint ignores it and does not alert. | https://tymhomes.com/free-bundle/ |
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
