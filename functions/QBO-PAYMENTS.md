# QuickBooks payments to Slack #tym_sales

When a client pays a QuickBooks Online invoice, `POST /api/qbo-webhook` posts it to #tym_sales. This replaces the Zapier zap. Payments under `QBO_MIN_AMOUNT` (default $100) are skipped. A payment id that already posted is not posted again, including an Update. Tokens are stored only in the `QBO_KV` binding and are never logged.

This repo has no `wrangler.toml`. The Pages project is connected to Git and the KV binding is set in the Cloudflare dashboard, the same way other function bindings are. Do not commit a namespace id.

## Environment variables and bindings

Set the secrets on the Cloudflare Pages project for Production and Preview. Encrypt every secret. Do not commit the values.

| Name | Required | Notes |
| --- | --- | --- |
| `QBO_CLIENT_ID` | Yes | Intuit app client id. It is sent on the authorize redirect. It is not a webhook secret. |
| `QBO_CLIENT_SECRET` | Yes | Intuit app client secret. Used only for the token request. |
| `QBO_WEBHOOK_VERIFIER` | Yes | Intuit webhook verifier. HMAC-SHA256 key for the `intuit-signature` header. |
| `SLACK_SALES_WEBHOOK_URL` | Yes, when you want posts | Slack incoming webhook for #tym_sales. If it is unset, the webhook still returns 200 and the background work logs a warning. |
| `QBO_MIN_AMOUNT` | No | Smallest payment total that posts, in dollars. Default **100**. A payment of exactly 100 posts. Anything under it does not. |
| `KIT_WEBHOOK_TOKEN` | Already set | Gates `GET /api/qbo-connect` only. The Intuit callback and the webhook do not use it. |
| `QBO_KV` | Yes | KV namespace binding. Holds the OAuth state (10 minutes), the refresh token, the access token and its expiry, the QuickBooks realm id, and posted payment ids (90 days). |

Create a KV namespace in the Cloudflare dashboard. On the Pages project, Settings, Functions, KV namespace bindings: variable name `QBO_KV`, then pick that namespace. Do this for Production and Preview.

## Setup order

1. In the Intuit Developer app, add this redirect URI exactly: `https://tymhomes.com/api/qbo-callback`
2. Copy the client id and client secret into `QBO_CLIENT_ID` and `QBO_CLIENT_SECRET`.
3. Bind `QBO_KV` as above.
4. Open this URL in a browser that can sign into the QuickBooks company (no real token in this doc):

`https://tymhomes.com/api/qbo-connect?token=<KIT_WEBHOOK_TOKEN>`

5. Intuit sends the browser to `/api/qbo-callback`. A plain Connected page means the refresh token is in `QBO_KV`.
6. In Intuit, set the webhook endpoint to `https://tymhomes.com/api/qbo-webhook`. Subscribe to Payment. Put the verifier in `QBO_WEBHOOK_VERIFIER`.
7. Put the #tym_sales incoming webhook in `SLACK_SALES_WEBHOOK_URL`.

The authorize URL is `https://appcenter.intuit.com/connect/oauth2` with scope `com.intuit.quickbooks.accounting`. API calls use `https://quickbooks.api.intuit.com` and `minorversion=75`. Intuit rotates refresh tokens. Every refresh response's `refresh_token` is written back to `QBO_KV` before the payment is read.

The Slack text is `:moneybag: Invoice paid`, then the customer name, the amount in USD, the invoice number or numbers, the payment date, and the payment method when QuickBooks sent one. Addresses and email addresses are not included.
