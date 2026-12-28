import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { startTestApp } from './helpers.js';
import { loadConfig, validateConfig } from '../src/config.js';

// A tiny stand-in for the N-Genius gateway
function fakeNgenius(outlet) {
  const orders = new Map(); const calls = []; let tokens = 0;
  let base;
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const json = body ? JSON.parse(body) : null;
    calls.push({ method: req.method, url: req.url, body: json, auth: req.headers.authorization, ct: req.headers['content-type'] });
    const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && req.url === '/identity/auth/access-token') {
      if (req.headers.authorization !== 'Basic KEY123') return send(401, { errors: [{ message: 'bad key' }] });
      tokens++; return send(200, { access_token: `tok${tokens}`, expires_in: 300 });
    }
    if (req.headers.authorization !== `Bearer tok${tokens}`) return send(401, {});
    if (req.method === 'POST' && req.url === `/transactions/outlets/${outlet}/orders`) {
      const reference = crypto.randomUUID();
      const o = { reference, action: json.action, amount: json.amount, _links: { payment: { href: `https://paypage.ngenius.test/?order=${reference}` } }, _embedded: { payment: [{ state: 'STARTED' }] } };
      orders.set(reference, o); return send(201, o);
    }
    const m = req.url.match(new RegExp(`^/transactions/outlets/${outlet}/orders/([^/]+)(/refund)?$`));
    if (req.method === 'GET' && m && orders.has(m[1])) return send(200, orders.get(m[1]));
    if (req.method === 'POST' && m && m[2]) { const o = orders.get(m[1]); o._embedded.payment[0].state = 'REFUNDED'; return send(200, { state: 'REFUNDED', _embedded: { 'cnp:refund': [{ _id: 'urn:refund:1', state: 'SUCCESS' }] } }); }
    send(404, {});
  });
  return new Promise((r) => server.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r({ server, orders, calls, base }); }));
}
const pay = (o, state = 'PURCHASED') => { o._embedded.payment = [{ state, _links: { 'cnp:refund': { href: `${o.__base}/transactions/outlets/OUT1/orders/${o.reference}/refund` } } }]; };

describe('N-Genius payments', () => {
  let app, g;
  before(async () => {
    g = await fakeNgenius('OUT1');
    app = await startTestApp({ paymentProvider: 'ngenius', ngenius: { apiKey: 'KEY123', outletId: 'OUT1', sandbox: true, realm: 'ni', baseUrl: g.base } });
    await app.login();
  });
  after(() => { app.close(); g.server.close(); });

  test('config: needs key and outlet; "network" is accepted as an alias', () => {
    assert.equal(loadConfig({ PAYMENT_PROVIDER: 'Network' }).paymentProvider, 'ngenius');
    assert.equal(validateConfig(loadConfig({ PAYMENT_PROVIDER: 'ngenius' })).length, 2);
    assert.equal(validateConfig(loadConfig({ PAYMENT_PROVIDER: 'ngenius', NGENIUS_API_KEY: 'a b', NGENIUS_OUTLET_ID: 'x' })).length, 0);
    assert.equal(loadConfig({ NGENIUS_SANDBOX: 'true' }).ngenius.realm, 'ni');
    assert.equal(loadConfig({}).ngenius.realm, 'networkinternational');
  });

  test('booking creates an AED order for the right amount (in fils) and returns the hosted page', async () => {
    const b = await app.book(app.slot(2, 10).id);
    assert.equal(b.status, 201);
    assert.match(b.body.checkoutUrl, /^https:\/\/paypage\.ngenius\.test\/\?order=/);
    const c = g.calls.find((x) => x.method === 'POST' && x.url.endsWith('/orders'));
    assert.equal(c.body.action, 'SALE');
    assert.deepEqual(c.body.amount, { currencyCode: 'AED', value: 30000 });
    assert.equal(c.body.merchantOrderReference, b.body.reference);
    assert.equal(c.ct, 'application/vnd.ni-payment.v2+json');
    assert.match(c.body.merchantAttributes.redirectUrl, /\/pay-return\/CO-[^/]+\/[\w-]+$/); // path only: N-Genius appends its own ?ref=
  });

  test('return URL goes to the status page whatever query N-Genius appends; paying confirms the booking by re-reading the order', async () => {
    const b = await app.book(app.slot(2, 11).id);
    const orderRef = new URL(b.body.checkoutUrl).searchParams.get('order');
    const r = await fetch(`${app.base}/pay-return/${b.body.reference}/${b.body.token}?ref=${orderRef}`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), `/status.html?ref=${b.body.reference}&t=${b.body.token}`);
    // not paid yet -> still pending
    assert.equal((await app.call('GET', `/api/bookings/${b.body.reference}/status?t=${b.body.token}`)).body.status, 'pending');
    g.orders.get(orderRef).__base = g.base; pay(g.orders.get(orderRef));
    assert.equal((await app.call('GET', `/api/bookings/${b.body.reference}/status?t=${b.body.token}`)).body.status, 'confirmed');
    assert.equal(app.dbBooking(b.body.reference).payment_ref, orderRef);
  });

  test('an order paid with a different amount is never accepted', async () => {
    const b = await app.book(app.slot(2, 12).id);
    const orderRef = new URL(b.body.checkoutUrl).searchParams.get('order');
    const o = g.orders.get(orderRef); o.__base = g.base; o.amount.value = 100; pay(o);
    assert.equal((await app.call('GET', `/api/bookings/${b.body.reference}/status?t=${b.body.token}`)).body.status, 'pending');
  });

  test('admin cancellation refunds through the N-Genius refund link; credentials never go to another host', async () => {
    const b = await app.book(app.slot(3, 10).id);
    const orderRef = new URL(b.body.checkoutUrl).searchParams.get('order');
    const o = g.orders.get(orderRef); o.__base = g.base; pay(o);
    await app.call('GET', `/api/bookings/${b.body.reference}/status?t=${b.body.token}`);
    const row = app.dbBooking(b.body.reference);
    const r = await app.call('POST', `/api/admin/bookings/${row.id}/refund/approve`, {}, { admin: true });
    assert.equal(r.status, 200);
    const rf = g.calls.find((x) => x.url.endsWith(`/${orderRef}/refund`));
    assert.deepEqual(rf.body, { amount: { currencyCode: 'AED', value: 30000 } });
    assert.equal(app.dbBooking(b.body.reference).status, 'refunded');
    // a refund link pointing at another host must be refused
    const b2 = await app.book(app.slot(3, 11).id);
    const ref2 = new URL(b2.body.checkoutUrl).searchParams.get('order');
    const o2 = g.orders.get(ref2); o2.__base = g.base; pay(o2); o2._embedded.payment[0]._links['cnp:refund'].href = 'https://evil.example/refund';
    await app.call('GET', `/api/bookings/${b2.body.reference}/status?t=${b2.body.token}`);
    const r2 = await app.call('POST', `/api/admin/bookings/${app.dbBooking(b2.body.reference).id}/refund/approve`, {}, { admin: true });
    assert.notEqual(r2.status, 200);
    assert.ok(!g.calls.some((x) => x.url.includes('evil')));
  });
});
