import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

test('P&L, cash flow and balance sheet agree with each other', async () => {
  const app = await startTestApp();
  try {
    await app.login();
    const b1 = await app.book(app.slot(3, 10).id); await app.pay(b1);
    const b2 = await app.book(app.slot(3, 11).id); await app.pay(b2);
    const id2 = app.ctx.db.prepare('SELECT id FROM bookings WHERE reference=?').get(b2.body.reference).id;
    assert.equal((await app.call('POST', `/api/admin/bookings/${id2}/refund/approve`, {}, { admin: true })).status, 200);
    await app.book(app.slot(3, 12).id); // unpaid: must not count anywhere

    const post = (p, b) => app.call('POST', p, b, { admin: true });
    assert.equal((await post('/api/admin/expenses', { date: '2026-10-19', category: 'Rent', net: 100, vat: 5, method: 'bank' })).status, 201);
    assert.equal((await post('/api/admin/equity', { date: '2026-10-19', kind: 'capital', amount: 1000, method: 'bank' })).status, 201);
    assert.equal((await post('/api/admin/equity', { date: '2026-10-19', kind: 'vat_payment', amount: 5, method: 'bank' })).status, 201);
    assert.equal((await post('/api/admin/expenses', { date: '2026-10-19', category: 'Nope', net: 1, method: 'bank' })).status, 400);
    assert.equal((await post('/api/admin/expenses', { date: '2026-10-19', category: 'Rent', net: -5, method: 'bank' })).status, 400);

    const r = (await app.call('GET', '/api/admin/reports?from=2026-10-01&to=2026-10-31', undefined, { admin: true })).body;
    assert.equal(r.pl.netRevenue, 285.71);
    assert.equal(r.pl.creditNotes, 285.71);
    assert.equal(r.pl.totalExpenses, 100);
    assert.equal(r.pl.netProfit, 185.71);
    assert.equal(r.cf.receipts.total, 600);
    assert.equal(r.cf.refunds, -300);
    assert.equal(r.cf.closing, 1190);
    assert.equal(r.cf.closing, r.cf.opening + r.cf.net);
    assert.equal(r.bs.bank, 1190);
    assert.equal(r.bs.vatPayable, 4.29);
    assert.equal(r.bs.check, 0, 'assets = liabilities + equity');
    assert.equal(r.series.length, 12);

    // a later period starts from the earlier closing balance
    const n = (await app.call('GET', '/api/admin/reports?from=2026-11-01&to=2026-11-30', undefined, { admin: true })).body;
    assert.equal(n.cf.opening, 1190);
    assert.equal(n.pl.netProfit, 0);
    assert.equal(n.bs.check, 0);

    assert.equal((await app.call('GET', '/api/admin/reports?from=bad&to=2026-10-31', undefined, { admin: true })).status, 400);
    assert.equal((await app.call('GET', '/api/admin/reports?from=2026-10-01&to=2026-10-31')).status, 401);
    const x = await app.call('GET', '/api/admin/reports.xlsx?from=2026-10-01&to=2026-10-31', undefined, { admin: true, raw: true });
    assert.equal(x.status, 200);
    assert.equal(Buffer.from(await x.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  } finally { await app.close(); }
});
