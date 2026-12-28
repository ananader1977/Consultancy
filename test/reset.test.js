import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

test('reset deletes demo bookings and keeps only the ticked live one', async () => {
  const app = await startTestApp();
  try {
    await app.login();
    const demo = await app.book(app.slot(3, 10).id); await app.pay(demo);
    const live = await app.book(app.slot(3, 11).id); await app.pay(live);
    await app.book(app.slot(3, 12).id); // unpaid demo
    const db = app.ctx.db;
    db.prepare("UPDATE bookings SET payment_ref='8c1f0e55-1111-4a2b-9c3d-aaaaaaaaaaaa' WHERE reference=?").run(live.body.reference); // looks like a real N-Genius order
    await app.call('POST', '/api/admin/expenses', { date: '2026-10-19', category: 'Rent', net: 10, method: 'bank' }, { admin: true });

    const pre = (await app.call('GET', '/api/admin/reset/preview', undefined, { admin: true })).body.bookings;
    assert.deepEqual(pre.filter((b) => b.live).map((b) => b.reference), [live.body.reference]);

    assert.equal((await app.call('POST', '/api/admin/reset', { confirm: 'no', keep: [] }, { admin: true })).status, 400);
    assert.equal((await app.call('POST', '/api/admin/reset', { confirm: 'RESET' }, { admin: true })).status, 400);
    assert.equal((await app.call('POST', '/api/admin/reset', { confirm: 'RESET', keep: [] })).status, 401);

    const keepId = pre.find((b) => b.live).id;
    const r = await app.call('POST', '/api/admin/reset', { confirm: 'RESET', keep: [keepId] }, { admin: true });
    assert.equal(r.status, 200);
    assert.equal(r.body.kept, 1);
    assert.equal(r.body.bookings, 2);
    const left = db.prepare('SELECT reference FROM bookings').all();
    assert.deepEqual(left.map((b) => b.reference), [live.body.reference]);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM invoices').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM payment_sessions WHERE booking_id<>?').get(keepId).n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM expenses').get().n, 1, 'expenses are not touched');
    // the freed slots can be booked again
    assert.equal((await app.book(app.slot(3, 10).id)).status, 201);
  } finally { await app.close(); }
});
