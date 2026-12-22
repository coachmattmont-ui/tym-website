import assert from 'node:assert/strict';
import test from 'node:test';
import { postSaleToSlack, saleDestination, saleFromSession } from './notify.js';

const sale = saleFromSession({ amount_total: 2900, currency: 'usd', customer_details: { name: 'Ash *Raf*', email: 'ash@example.com', phone: '8015550100' } }, 'proj1');

test('Layout sale goes to the Quo sales webhook with a Bearer key when configured', async () => {
  const calls = [];
  const f = async (url, options) => { calls.push({ url: String(url), options }); return new Response('ok'); };
  const env = { QUO_SALES_WEBHOOK_URL: 'https://quo.example/sales', QUO_SALES_WEBHOOK_SECRET: 'k', YT_SALES_WEBHOOK_URL: 'https://hooks.slack.test/x' };
  assert.equal(saleDestination(env).kind, 'quo');
  assert.equal(await postSaleToSlack(env, sale, f), true);
  assert.equal(calls[0].url, 'https://quo.example/sales');
  assert.equal(calls[0].options.headers.authorization, 'Bearer k');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.type, 'sale');
  assert.equal(body.source, 'layout_tool_stripe');
  assert.equal(body.business, 'Tym');
  assert.equal(body.name, 'Ash *Raf*');
  assert.equal(body.amount, '$29.00');
  assert.equal(body.amount_cents, 2900);
  assert.equal(body.email, 'ash@example.com');
  assert.equal(body.phone, '(801) 555-0100');
  assert.equal(body.project_id, 'proj1');
  assert.equal(body.text.includes('*'), false);
  assert.match(body.text, /bought Layout Tool/);
});

test('Layout sale falls back to Slack without Quo settings', async () => {
  const calls = [];
  const f = async (url, options) => { calls.push({ url: String(url), options }); return new Response('ok'); };
  assert.equal(await postSaleToSlack({ YT_SALES_WEBHOOK_URL: 'https://hooks.slack.test/x' }, sale, f), true);
  assert.equal(calls[0].url, 'https://hooks.slack.test/x');
  assert.equal(calls[0].options.headers.authorization, undefined);
});

test('Quo URL without its secret does not count as configured', () => {
  assert.equal(saleDestination({ QUO_SALES_WEBHOOK_URL: 'https://quo.example/sales', YT_SALES_WEBHOOK_URL: 'https://hooks.slack.test/x' }).kind, 'slack');
});
