import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

test('post-paid: accepted now, paid after the service, invoice then', async () => {
  const app = await startTestApp({ vat0: true });
  try {
    await app.login();
    const svc = (await app.call('GET', '/api/config')).body.services[0];
    const mk = (hour, extra = {}) => app.call('POST', '/api/admin/bookings', { name: 'Trusted Client', mobile: '+971501119999', email: 'c@example.com', serviceId: svc.id, platform: 'Zoom', slotId: app.slot(3, hour).id, paymentMethod: 'postpaid', ...extra }, { admin: true });

    const r = await mk(10);
    assert.equal(r.status, 201);
    const id = r.body.booking.id;
    assert.equal(r.body.booking.status, 'confirmed');
    assert.equal(r.body.booking.payment_status, 'unpaid');
    assert.equal(r.body.booking.payment_method, 'postpaid');
    assert.equal(app.ctx.db.prepare('SELECT COUNT(*) n FROM invoices').get().n, 0, 'no invoice before payment');
    const dash = (await app.call('GET', '/api/admin/dashboard', undefined, { admin: true })).body;
    assert.equal(dash.postpaidDue, 1); assert.equal(dash.postpaidDueTotal, 300);
    const list = (await app.call('GET', '/api/admin/bookings?status=postpaid_due', undefined, { admin: true })).body.bookings;
    assert.equal(list.length, 1);

    // discount still possible before payment
    assert.equal((await app.call('POST', `/api/admin/bookings/${id}/discount`, { percent: 10 }, { admin: true })).body.booking.total, 270);
    // the slot stays taken
    assert.equal((await app.book(app.slot(3, 10).id)).status, 409);
    // paying with method "postpaid" is refused; a real method works, even after the appointment time
    assert.equal((await app.call('POST', `/api/admin/bookings/${id}/mark-paid`, { method: 'postpaid' }, { admin: true })).status, 400);
    app.clock.advance(4 * 24 * 3600 * 1000); await app.login(); // the admin session lasts 12 h
    const paid = await app.call('POST', `/api/admin/bookings/${id}/mark-paid`, { method: 'bank_transfer', reference: 'TRX1' }, { admin: true });
    assert.equal(paid.status, 200);
    const row = app.ctx.db.prepare('SELECT payment_status,payment_method,total FROM bookings WHERE id=?').get(id);
    assert.deepEqual({ ...row }, { payment_status: 'paid', payment_method: 'bank_transfer', total: 270 });
    assert.equal(app.ctx.db.prepare('SELECT COUNT(*) n FROM invoices WHERE booking_id=?').get(id).n, 1);
  } finally { await app.close(); }
});

test('post-paid: accept an existing pending booking; cancel without refund', async () => {
  const app = await startTestApp({ vat0: true });
  try {
    await app.login();
    const b = await app.book(app.slot(3, 10).id);
    const id = app.ctx.db.prepare('SELECT id FROM bookings WHERE reference=?').get(b.body.reference).id;
    const a = await app.call('POST', `/api/admin/bookings/${id}/postpaid`, {}, { admin: true });
    assert.equal(a.body.booking.status, 'confirmed');
    assert.equal((await app.call('POST', `/api/admin/bookings/${id}/postpaid`, {}, { admin: true })).status, 409, 'only once');
    // the client can cancel from their link, with no refund involved
    const c = await app.call('POST', `/api/manage/${b.body.reference}/refund-request`, { t: b.body.token, reason: 'changed my mind' });
    assert.equal(c.status, 200);
    assert.equal(app.ctx.db.prepare('SELECT status,payment_status FROM bookings WHERE id=?').get(id).status, 'cancelled');
    // the slot is free again
    assert.equal((await app.book(app.slot(3, 10).id)).status, 201);
  } finally { await app.close(); }
});
