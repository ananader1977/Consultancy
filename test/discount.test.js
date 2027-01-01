import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

test('admin discount before payment: partial, 100%, and not after paying', async () => {
  const app = await startTestApp({ vat0: true });
  try {
    await app.login();
    const idOf = (ref) => app.ctx.db.prepare('SELECT id FROM bookings WHERE reference=?').get(ref).id;
    const disc = (id, percent) => app.call('POST', `/api/admin/bookings/${id}/discount`, { percent }, { admin: true });

    const a = await app.book(app.slot(3, 10).id); const ida = idOf(a.body.reference);
    assert.equal((await disc(ida, 101)).status, 400);
    assert.equal((await disc(ida, -1)).status, 400);
    const r = await disc(ida, 20);
    assert.equal(r.status, 200);
    assert.equal(r.body.booking.total, 240);
    assert.equal(r.body.booking.status, 'pending');
    assert.equal((await disc(ida, 50)).body.booking.total, 150, 'discount is always from the list price, not compounded');
    assert.equal((await disc(ida, 0)).body.booking.total, 300, '0% restores the list price');
    await disc(ida, 25);
    const old = new URL(a.body.checkoutUrl).searchParams.get('s');
    const fresh = await app.call('POST', `/api/bookings/${a.body.reference}/pay`, { t: a.body.token }); // the client opens the link again: a new checkout at the new amount
    assert.notEqual(new URL(fresh.body.checkoutUrl).searchParams.get('s'), old);
    await app.pay({ body: fresh.body });
    const paid = app.ctx.db.prepare('SELECT total,payment_status FROM bookings WHERE id=?').get(ida);
    assert.deepEqual({ ...paid }, { total: 225, payment_status: 'paid' });
    assert.match(app.ctx.db.prepare('SELECT description FROM invoices WHERE booking_id=?').get(ida).description, /25% discount/);
    assert.equal((await disc(ida, 10)).status, 409, 'too late once paid');

    const b = await app.book(app.slot(3, 11).id); const idb = idOf(b.body.reference);
    const free = await disc(idb, 100);
    assert.equal(free.status, 200);
    assert.equal(free.body.booking.status, 'confirmed');
    assert.equal(free.body.booking.total, 0);
    assert.ok(app.ctx.db.prepare('SELECT 1 FROM invoices WHERE booking_id=?').get(idb), 'invoice issued for the free booking');

    // admin creating a booking with a discount
    const svc = (await app.call('GET', '/api/config')).body.services[0];
    const c = await app.call('POST', '/api/admin/bookings', { name: 'Walk In', mobile: '+971501112222', serviceId: svc.id, platform: 'Zoom', slotId: app.slot(3, 12).id, paymentMethod: 'cash', discountPct: 50 }, { admin: true });
    assert.equal(c.status, 201);
    assert.equal(c.body.booking.total, 150);
  } finally { await app.close(); }
});
