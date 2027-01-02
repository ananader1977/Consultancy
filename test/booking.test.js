import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';
import { HOUR, MINUTE, parts } from '../src/time.js';

describe('slots and pricing', () => {
  let app;
  before(async () => { app = await startTestApp(); });
  after(() => app.close());

  test('public config shows both services with AED prices and 5% VAT', async () => {
    const r = await app.call('GET', '/api/config');
    assert.equal(r.status, 200);
    const [online, offline] = r.body.services;
    assert.deepEqual([online.name, online.price, online.vat, online.total], ['Online', 300, 14.29, 300]);
    assert.deepEqual([offline.name, offline.price, offline.vat, offline.total], ['Office', 500, 23.81, 500]);
  });

  test('slots are 1 hour, 10:00-18:00 with no lunch break, never on Sunday', async () => {
    const r = await app.call('GET', '/api/slots?from=2026-10-19&to=2026-10-26');
    assert.equal(r.status, 200);
    const hoursSeen = new Set();
    const daysSeen = new Set();
    for (const s of r.body.slots) {
      const p = parts(s.start);
      assert.equal(s.end - s.start, HOUR, 'every slot is exactly one hour');
      assert.ok(p.hour >= 10 && p.hour <= 17, `hour ${p.hour} inside 10-18`);
      assert.notEqual(p.dow, 0, 'no Sunday slots');
      hoursSeen.add(p.hour);
      daysSeen.add(p.dow);
    }
    assert.deepEqual([...hoursSeen].sort((a, b) => a - b), [10, 11, 12, 13, 14, 15, 16, 17]);
    assert.deepEqual([...daysSeen].sort(), [1, 2, 3, 4, 5, 6], 'Monday-Saturday are open');
    assert.ok(app.slot(0, 13), '13:00 is bookable (no lunch break)');
    assert.equal(app.slot(6, 10), undefined, 'Sunday 25 Oct has no slots');
  });

  test('VAT can be inclusive or exclusive of the listed price', async () => {
    const { service } = app.ctx;
    assert.deepEqual(service.breakdown(500, { vat_rate: 5, prices_include_vat: false }), { net: 500, vat: 25, total: 525 });
    assert.deepEqual(service.breakdown(500, { vat_rate: 5, prices_include_vat: true }), { net: 476.19, vat: 23.81, total: 500 });
  });

  test('past slots and bad date ranges are rejected', async () => {
    assert.equal((await app.call('GET', '/api/slots?from=nope')).status, 400);
    assert.equal((await app.call('GET', '/api/slots?from=2026-10-19&to=2026-10-18')).status, 400);
    assert.equal((await app.call('GET', '/api/slots?from=2026-10-19&to=2027-10-19')).status, 400);
  });
});

describe('creating bookings', () => {
  let app;
  before(async () => { app = await startTestApp(); });
  after(() => app.close());

  test('name and mobile are mandatory; email is optional but validated when given', async () => {
    const s = app.slot(1, 10);
    for (const bad of [{ name: '' }, { name: 'A' }, { mobile: '' }, { mobile: 'abc' }, { mobile: '123' }, { email: 'not-an-email' }]) {
      const r = await app.book(s.id, bad);
      assert.equal(r.status, 400, JSON.stringify(bad));
    }
    assert.equal((await app.book(s.id, { mobile: '050 123 4567' })).status, 201, 'local format with spaces is accepted');
  });

  test('online service needs phone call, Zoom or Botim; offline does not', async () => {
    assert.equal((await app.book(app.slot(1, 11).id, { platform: '' })).status, 400);
    assert.equal((await app.book(app.slot(1, 11).id, { platform: 'Microsoft Teams' })).status, 400, 'Teams no longer offered');
    const ar = await app.call('POST', '/api/bookings', app.customer({ slotId: app.slot(1, 11).id, platform: 'Skype' }), { headers: { 'X-Lang': 'ar' } });
    assert.match(ar.body.error, /بوتيم/);
    assert.equal((await app.book(app.slot(1, 11).id, { platform: 'Botim', email: 'botim@example.com' })).status, 201);
    assert.equal((await app.book(app.slot(1, 16).id, { platform: 'Phone call' })).status, 201);
    assert.deepEqual((await app.call('GET', '/api/config')).body.platforms, ['Phone call', 'Zoom', 'Botim']);
    const off = await app.book(app.slot(1, 12).id, { serviceId: 2, platform: '' });
    assert.equal(off.status, 201);
    assert.equal(off.body.total, 500);
  });

  test('booking references are auto-generated and never duplicate', async () => {
    const refs = new Set();
    for (let h = 14; h <= 17; h++) {
      const r = await app.book(app.slot(2, h).id);
      assert.equal(r.status, 201);
      assert.match(r.body.reference, /^CO-2610-\d{5}$/);
      refs.add(r.body.reference);
    }
    assert.equal(refs.size, 4);
    const dupes = app.ctx.db.prepare('SELECT reference, COUNT(*) n FROM bookings GROUP BY reference HAVING n>1').all();
    assert.equal(dupes.length, 0);
  });

  test('a new booking is pending, unpaid, has NO invoice and customer is sent to the payment page', async () => {
    const r = await app.book(app.slot(3, 10).id);
    assert.equal(r.status, 201);
    assert.ok(r.body.checkoutUrl.includes('/pay-mock.html'));
    const st = await app.status(r);
    assert.equal(st.body.status, 'pending');
    assert.equal(st.body.paymentStatus, 'unpaid');
    assert.equal(st.body.invoiceNumber, null);
    assert.equal(app.ctx.db.prepare('SELECT COUNT(*) n FROM invoices').get().n, 0, 'no invoice before payment');
  });

  test('unknown slot / service / blocked input are rejected', async () => {
    assert.equal((await app.book(999999)).status, 409);
    assert.equal((await app.book('x')).status, 400);
    assert.equal((await app.book(app.slot(3, 11).id, { serviceId: 77 })).status, 400);
  });
});

describe('double booking and the 10-minute lock', () => {
  let app;
  before(async () => { app = await startTestApp(); });
  after(() => app.close());

  test('two simultaneous requests for the same slot: exactly one wins', async () => {
    const s = app.slot(1, 10);
    const results = await Promise.all([
      app.book(s.id, { email: 'a@example.com' }),
      app.book(s.id, { email: 'b@example.com' }),
      app.book(s.id, { email: 'c@example.com' }),
      app.book(s.id, { email: 'd@example.com' }),
    ]);
    const codes = results.map((r) => r.status).sort();
    assert.deepEqual(codes, [201, 409, 409, 409]);
    assert.equal(app.ctx.db.prepare("SELECT COUNT(*) n FROM bookings WHERE slot_id=? AND status='pending'").get(s.id).n, 1);
  });

  test('the database itself refuses two active bookings on one slot', () => {
    const s = app.slot(1, 11);
    const ins = () => app.ctx.db.prepare(`INSERT INTO bookings(reference,customer_name,mobile,email,service_id,service_name,service_kind,slot_id,start_ts,end_ts,net,vat,total,manage_token,created_at,updated_at)
      VALUES(?, 'x','+971500000000','x@x.com',1,'Online','online',?,?,?,1,0,1,'t',0,0)`).run(`RAW-${Math.random()}`, s.id, s.start_ts, s.end_ts);
    ins();
    assert.throws(ins, /UNIQUE/);
  });

  test('a locked slot disappears from the public calendar', async () => {
    const s = app.slot(2, 10);
    const before = (await app.call('GET', '/api/slots?from=2026-10-21&to=2026-10-22')).body.slots.map((x) => x.id);
    assert.ok(before.includes(s.id));
    await app.book(s.id);
    const after = (await app.call('GET', '/api/slots?from=2026-10-21&to=2026-10-22')).body.slots.map((x) => x.id);
    assert.ok(!after.includes(s.id), 'booked/locked slot hidden');
  });

  test('the lock lasts 10 minutes, then the slot is released for others', async () => {
    const s = app.slot(2, 11);
    const first = await app.book(s.id, { email: 'first@example.com' });
    assert.equal(first.status, 201);
    assert.equal(first.body.lockExpires - app.clock.now(), 10 * MINUTE);

    app.clock.advance(9 * MINUTE + 59 * 1000);
    assert.equal((await app.book(s.id, { email: 'early@example.com' })).status, 409, 'still locked at 9:59');

    app.clock.advance(2 * 1000); // 10:01
    const ids = (await app.call('GET', '/api/slots?from=2026-10-21&to=2026-10-22')).body.slots.map((x) => x.id);
    assert.ok(ids.includes(s.id), 'slot visible again after the lock expires');
    assert.equal((await app.status(first)).body.status, 'expired');

    const second = await app.book(s.id, { email: 'second@example.com' });
    assert.equal(second.status, 201, 'someone else can now book it');
  });

  test('payment after the hold expired: honoured if the slot is still free', async () => {
    const s = app.slot(3, 12);
    const b = await app.book(s.id, { email: 'late-free@example.com' });
    app.clock.advance(11 * MINUTE);
    await app.call('GET', '/api/slots?from=2026-10-22&to=2026-10-23'); // sweep
    assert.equal(app.dbBooking(b.body.reference).status, 'expired');
    const r = await app.ctx.service.handlePayment(app.dbBooking(b.body.reference).id, 'pi_late_1');
    assert.equal(r.booking.status, 'confirmed');
    assert.ok(r.invoice.number.startsWith('INV-'));
  });

  test('payment after the hold expired and the slot was re-booked: automatic full refund, no invoice', async () => {
    const s = app.slot(3, 14);
    const slow = await app.book(s.id, { email: 'slow@example.com' });
    app.clock.advance(11 * MINUTE);
    const fast = await app.book(s.id, { email: 'fast@example.com' });
    assert.equal(fast.status, 201);
    const r = await app.ctx.service.handlePayment(app.dbBooking(slow.body.reference).id, 'pi_late_2');
    assert.equal(r.conflict, true);
    const row = app.dbBooking(slow.body.reference);
    assert.equal(row.status, 'refunded');
    assert.equal(row.payment_status, 'refunded');
    assert.ok(row.refund_ref.startsWith('re_mock_'));
    assert.equal(app.ctx.db.prepare('SELECT COUNT(*) n FROM invoices WHERE booking_id=?').get(row.id).n, 0);
    assert.equal(app.dbBooking(fast.body.reference).status, 'pending', 'the other customer keeps the slot');
    await app.ctx.flush();
    const mail = app.ctx.db.prepare("SELECT * FROM outbox WHERE to_addr='slow@example.com' AND subject LIKE 'Booking could not be completed%'").get();
    assert.ok(mail, 'customer is told about the automatic refund');
  });
});

describe('payment, invoice and notifications', () => {
  let app;
  let booking;
  before(async () => {
    app = await startTestApp();
    await app.login();
    const set = await app.call('PUT', '/api/admin/settings', { owner_email: 'owner@example.com', company_trn: '100123456700003', company_address: 'Office 1, Dubai' }, { admin: true });
    assert.equal(set.status, 200);
    booking = await app.book(app.slot(2, 10).id, { email: 'client@example.com' });
  });
  after(() => app.close());

  test('paying confirms the booking and issues a sequential tax invoice', async () => {
    const r = await app.pay(booking);
    assert.equal(r.status, 200);
    const st = (await app.status(booking)).body;
    assert.equal(st.status, 'confirmed');
    assert.equal(st.paymentStatus, 'paid');
    assert.equal(st.invoiceNumber, 'INV-2026-000001');
    const inv = app.ctx.db.prepare('SELECT * FROM invoices').get();
    assert.deepEqual([inv.net, inv.vat, inv.total, inv.vat_rate], [285.71, 14.29, 300, 5]);
    assert.equal(inv.supplier_trn, '100123456700003');
    const b2 = await app.book(app.slot(2, 11).id, { email: 'two@example.com' });
    await app.pay(b2);
    assert.equal((await app.status(b2)).body.invoiceNumber, 'INV-2026-000002');
  });

  test('paying twice does not create a second invoice', async () => {
    const id = app.dbBooking(booking.body.reference).id;
    await app.ctx.service.handlePayment(id, 'pi_again');
    assert.equal(app.ctx.db.prepare('SELECT COUNT(*) n FROM invoices WHERE booking_id=?').get(id).n, 1);
  });

  test('the invoice downloads as a real PDF only with the signed link', async () => {
    const st = (await app.status(booking)).body;
    const ok = await app.call('GET', `/api/invoices/${st.invoiceNumber}/pdf?t=${st.invoiceToken}`, undefined, { raw: true });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('content-type'), 'application/pdf');
    assert.ok(ok.headers.get('content-disposition').includes(`filename="${st.reference}.pdf"`), 'file is named after the booking reference');
    const buf = Buffer.from(await ok.arrayBuffer());
    assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
    assert.ok(buf.toString('latin1').includes('%%EOF'));
    assert.equal((await app.call('GET', `/api/invoices/${st.invoiceNumber}/pdf?t=wrong`, undefined, { raw: true })).status, 404);
    assert.equal((await app.call('GET', `/api/invoices/${st.invoiceNumber}/pdf`, undefined, { raw: true })).status, 404);
  });

  test('client and owner are emailed, invoice + calendar attached, WhatsApp sent', async () => {
    const rows = app.ctx.db.prepare('SELECT * FROM outbox WHERE booking_id=? ORDER BY id').all(app.dbBooking(booking.body.reference).id);
    const clientMail = rows.find((r) => r.channel === 'email' && r.to_addr === 'client@example.com' && /Booking confirmed/.test(r.subject));
    const ownerMail = rows.find((r) => r.channel === 'email' && r.to_addr === 'owner@example.com');
    const wa = rows.find((r) => r.channel === 'whatsapp' && r.subject === 'booking_confirmation');
    assert.ok(clientMail, 'client email');
    assert.ok(ownerMail, 'owner email');
    assert.ok(wa, 'whatsapp message');
    assert.match(clientMail.attachment, /CO-2610-00001\.pdf/);
    assert.match(clientMail.attachment, /\.ics/);
    assert.match(clientMail.subject, /Booking confirmed/);
    assert.match(ownerMail.subject, /^\[Admin\]/);
    assert.equal(wa.to_addr, '971501234567', 'WhatsApp number is digits-only with country code');
    assert.match(wa.body, /booking_confirmation/);
  });

  test('an unpaid booking only gets the payment link: no confirmation or invoice', async () => {
    const b = await app.book(app.slot(4, 10).id, { email: 'unpaid@example.com' });
    await app.ctx.flush();
    const msgs = app.ctx.db.prepare('SELECT * FROM outbox WHERE booking_id=?').all(app.dbBooking(b.body.reference).id);
    assert.deepEqual(msgs.map((m) => m.subject).sort(), [`Payment link - ${b.body.reference}`, 'payment_link']);
    assert.equal(app.ctx.db.prepare('SELECT COUNT(*) n FROM invoices WHERE booking_id=?').get(app.dbBooking(b.body.reference).id).n, 0);
  });
});

describe('rescheduling', () => {
  let app;
  before(async () => { app = await startTestApp(); });
  after(() => app.close());

  async function paid(day, hour, extra) {
    const b = await app.book(app.slot(day, hour).id, extra);
    await app.pay(b);
    return b;
  }
  const resched = (b, slotId) => app.call('POST', `/api/manage/${b.body.reference}/reschedule`, { t: b.body.token, slotId });

  test('free reschedule more than 24h before: old slot is released, new slot taken', async () => {
    const b = await paid(3, 10);
    const old = app.slot(3, 10);
    const target = app.slot(4, 15);
    const r = await resched(b, target.id);
    assert.equal(r.status, 200);
    assert.equal(r.body.start, target.start_ts);
    assert.equal(r.body.rescheduleCount, 1);
    const free = (await app.call('GET', '/api/slots?from=2026-10-22&to=2026-10-24')).body.slots.map((s) => s.id);
    assert.ok(free.includes(old.id), 'old slot is available again');
    assert.ok(!free.includes(target.id), 'new slot is now taken');
    assert.equal(app.ctx.db.prepare('SELECT appointment_text t FROM invoices').get().t.includes('15:00'), true, 'invoice shows the new time');
  });

  test('cannot move onto a slot that is already booked', async () => {
    const a = await paid(5, 10);
    const b = await paid(5, 11);
    const r = await resched(b, app.slot(5, 10).id);
    assert.equal(r.status, 409);
    assert.equal(app.dbBooking(b.body.reference).start_ts, app.slot(5, 11).start_ts);
    assert.ok(a);
  });

  test('exactly 3h before is still free; one second later it is not', async () => {
    const b = await paid(0, 14); // Mon 14:00; now Mon 08:00 -> 6h
    app.clock.advance(3 * HOUR); // Mon 11:00 -> exactly 3h
    assert.equal((await app.status(b)).body.canReschedule, true);
    app.clock.advance(1000);
    const st = (await app.status(b)).body;
    assert.equal(st.canReschedule, false);
    const r = await resched(b, app.slot(3, 17).id);
    assert.equal(r.status, 403);
    assert.match(r.body.error, /3 hours/);
    app.clock.advance(-3 * HOUR - 1000);
  });

  test('wrong token cannot reschedule or even view a booking', async () => {
    const b = await paid(4, 14);
    const r = await app.call('POST', `/api/manage/${b.body.reference}/reschedule`, { t: 'nope', slotId: app.slot(5, 14).id });
    assert.equal(r.status, 404);
    assert.equal((await app.call('GET', `/api/manage/${b.body.reference}?t=nope`)).status, 404);
  });

  test('lookup by reference + email works, wrong email does not', async () => {
    const b = await paid(2, 17, { email: 'findme@example.com' });
    const ok = await app.call('POST', '/api/manage/lookup', { reference: b.body.reference, email: 'FindMe@example.com' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.token, b.body.token);
    assert.equal((await app.call('POST', '/api/manage/lookup', { reference: b.body.reference, email: 'other@example.com' })).status, 404);
  });

  test('unpaid bookings cannot be rescheduled', async () => {
    const b = await app.book(app.slot(5, 12).id);
    assert.equal((await resched(b, app.slot(5, 14).id)).status, 409);
  });
});

describe('terms and conditions', () => {
  let app;
  before(async () => { app = await startTestApp(); await app.login(); });
  after(() => app.close());

  test('customers must accept the terms before they can book and pay', async () => {
    const s = app.slot(1, 10);
    for (const v of [undefined, false, 'yes', 1]) {
      const r = await app.book(s.id, { acceptTerms: v });
      assert.equal(r.status, 400, String(v));
      assert.match(r.body.error, /Terms/);
    }
    assert.equal(app.ctx.db.prepare('SELECT COUNT(*) n FROM bookings').get().n, 0, 'nothing is created or held');
    const ok = await app.book(s.id);
    assert.equal(ok.status, 201);
    assert.equal(app.dbBooking(ok.body.reference).terms_accepted_at, app.clock.now(), 'acceptance time is recorded');
  });

  test('the terms text is public and editable by the admin', async () => {
    const t = await app.call('GET', '/api/terms');
    assert.equal(t.status, 200);
    assert.match(t.body.text, /up to 2 times within 30 calendar days/);
    assert.doesNotMatch(t.body.text, /refund/i);
    const up = await app.call('PUT', '/api/admin/settings', { terms_text: 'Our new terms.\n\n1. Something\nDetails here.' }, { admin: true });
    assert.equal(up.status, 200);
    assert.match((await app.call('GET', '/api/terms')).body.text, /Our new terms/);
    assert.equal((await app.call('PUT', '/api/admin/settings', { terms_text: 'short' }, { admin: true })).status, 400);
  });

  test('bookings the admin enters for a client do not need the checkbox', async () => {
    const r = await app.call('POST', '/api/admin/bookings', { name: 'Walk In', mobile: '+971501112233', email: 'walkin@example.com', serviceId: 2, slotId: app.slot(2, 11).id, markPaid: true }, { admin: true });
    assert.equal(r.status, 201);
    assert.equal(r.body.booking.terms_accepted_at, null);
    assert.equal(r.body.booking.status, 'confirmed');
  });
});

describe('bookings without an email address', () => {
  let app;
  before(async () => { app = await startTestApp(); await app.login(); });
  after(() => app.close());

  test('a client can book and pay with only name and mobile; no client email is attempted', async () => {
    const b = await app.book(app.slot(1, 10).id, { email: undefined, name: 'No Email', mobile: '050 777 8888' });
    assert.equal(b.status, 201);
    await app.pay(b);
    const row = app.dbBooking(b.body.reference);
    assert.equal(row.email, '');
    assert.equal(row.status, 'confirmed');
    const st = (await app.status(b)).body;
    assert.equal(st.hasEmail, false);
    const toClient = app.ctx.db.prepare("SELECT COUNT(*) n FROM outbox WHERE booking_id=? AND channel='email' AND to_addr=''").get(row.id).n;
    assert.equal(toClient, 0);
    assert.ok(app.ctx.db.prepare("SELECT COUNT(*) n FROM outbox WHERE booking_id=? AND channel='whatsapp'").get(row.id).n >= 1, 'WhatsApp still goes out');
  });

  test('clients find their booking with reference + mobile number (any format)', async () => {
    const b = await app.book(app.slot(1, 11).id, { email: undefined, mobile: '+971 50 123 9999' });
    await app.pay(b);
    for (const m of ['0501239999', '+971501239999', '00971 50 123 9999']) {
      const r = await app.call('POST', '/api/manage/lookup', { reference: b.body.reference.toLowerCase(), mobile: m });
      assert.equal(r.status, 200, m);
      assert.equal(r.body.token, b.body.token);
    }
    assert.equal((await app.call('POST', '/api/manage/lookup', { reference: b.body.reference, mobile: '0509999999' })).status, 404);
    assert.equal((await app.call('POST', '/api/manage/lookup', { reference: b.body.reference })).status, 404);
  });

  test('the admin can add (or remove) an email later, and the client is then emailed', async () => {
    const b = await app.book(app.slot(2, 10).id, { email: undefined });
    await app.pay(b);
    const id = app.dbBooking(b.body.reference).id;
    const r = await app.call('PATCH', `/api/admin/bookings/${id}`, { email: 'added@example.com' }, { admin: true });
    assert.equal(r.status, 200);
    await app.ctx.flush();
    assert.ok(app.ctx.db.prepare("SELECT COUNT(*) n FROM outbox WHERE booking_id=? AND to_addr='added@example.com'").get(id).n >= 1);
    assert.equal((await app.call('PATCH', `/api/admin/bookings/${id}`, { email: '' }, { admin: true })).status, 200);
    const c = await app.call('POST', '/api/admin/bookings', { name: 'Walk In', mobile: '+971501112233', serviceId: 1, platform: 'Zoom', slotId: app.slot(2, 11).id, markPaid: true }, { admin: true });
    assert.equal(c.status, 201, 'admin can create a booking without email');
  });
});

describe('VAT is not applicable and the not-medical notice', () => {
  let app;
  before(async () => { app = await startTestApp({ vat0: true }); });
  after(() => app.close());
  test('terms state VAT is not applicable and the service is not medical', async () => {
    const en = (await app.call('GET', '/api/terms')).body.text;
    const ar = (await app.call('GET', '/api/terms?lang=ar')).body.text;
    assert.match(en, /VAT is not applicable/);
    assert.match(en, /not linked to psychiatry/);
    assert.match(ar, /لا ترتبط دراساتنا أو نتائجها بالطب النفسي/);
    assert.match(ar, /ضريبة القيمة المضافة غير مطبقة/);
    assert.doesNotMatch(en + ar, /999/);
    const cfg = (await app.call('GET', '/api/config')).body;
    assert.equal(cfg.vatRate, 0);
  });
});

describe('payment links', () => {
  let app;
  before(async () => { app = await startTestApp(); await app.login(); });
  after(() => app.close());
  const A = (m, p, b) => app.call(m, p, b, { admin: true });
  const out = (id) => app.ctx.db.prepare('SELECT * FROM outbox WHERE booking_id=? ORDER BY id').all(id);

  test('client gets the payment link by WhatsApp (and email) when they start checkout', async () => {
    const b = await app.book(app.slot(2, 10).id, { email: 'paylink@example.com' });
    await app.ctx.flush();
    const id = app.dbBooking(b.body.reference).id;
    const msgs = out(id);
    assert.ok(msgs.some((m) => m.channel === 'whatsapp' && m.subject === 'payment_link' && m.body.includes(`/pay.html?ref=${b.body.reference}&t=${b.body.token}`)));
    assert.ok(msgs.some((m) => m.channel === 'email' && /Payment link/.test(m.subject) && m.body.includes('/pay.html?ref=')));
  });

  test('admin sends the link for a pending booking; hold extended; link opens checkout; payment confirms', async () => {
    const b = await app.book(app.slot(2, 11).id);
    const id = app.dbBooking(b.body.reference).id;
    const r = await A('POST', `/api/admin/bookings/${id}/payment-link`, {});
    assert.equal(r.status, 200);
    assert.match(r.body.payUrl, /\/pay\.html\?ref=CO-/);
    assert.ok(r.body.booking.lock_expires >= app.ctx.now() + 23 * HOUR, 'held for 24h');
    app.clock.advance(2 * HOUR); // well past the normal 10-minute hold
    const p = await app.call('POST', `/api/bookings/${b.body.reference}/pay`, { t: b.body.token });
    assert.equal(p.status, 200);
    assert.ok(p.body.checkoutUrl);
    const sid = new URL(p.body.checkoutUrl).searchParams.get('s');
    assert.equal((await app.call('POST', `/api/pay/mock/${sid}/complete`, {})).status, 200);
    await app.ctx.flush();
    assert.equal(app.dbBooking(b.body.reference).status, 'confirmed');
    const again = await app.call('POST', `/api/bookings/${b.body.reference}/pay`, { t: b.body.token });
    assert.equal(again.body.paid, true);
    assert.equal((await A('POST', `/api/admin/bookings/${id}/payment-link`, {})).status, 409, 'not for paid bookings');
    app.clock.advance(-2 * HOUR);
  });

  test('an expired link cannot be paid; wrong token rejected', async () => {
    const b = await app.book(app.slot(3, 10).id);
    assert.equal((await app.call('POST', `/api/bookings/${b.body.reference}/pay`, { t: 'bad' })).status, 404);
    app.clock.advance(11 * 60000);
    const r = await app.call('POST', `/api/bookings/${b.body.reference}/pay`, { t: b.body.token }, { headers: { 'X-Lang': 'ar' } });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /انتهت صلاحية رابط الدفع/);
    app.clock.advance(-11 * 60000);
  });
});

describe('admin-created unpaid booking', () => {
  let app;
  before(async () => { app = await startTestApp(); await app.login(); });
  after(() => app.close());
  test('sends the payment link to the client email and WhatsApp automatically', async () => {
    const r = await app.call('POST', '/api/admin/bookings', { name: 'Admin Made', mobile: '+971501112222', email: 'adminmade@example.com', serviceId: 1, platform: 'Zoom', slotId: app.slot(2, 10).id }, { admin: true });
    assert.equal(r.status, 201);
    assert.match(r.body.payUrl, /\/pay\.html\?ref=/);
    await app.ctx.flush();
    const msgs = app.ctx.db.prepare('SELECT * FROM outbox WHERE booking_id=?').all(r.body.booking.id);
    assert.ok(msgs.some((m) => m.to_addr === 'adminmade@example.com' && /Payment link/.test(m.subject)));
    assert.ok(msgs.some((m) => m.channel === 'whatsapp' && m.subject === 'payment_link'));
  });
});

describe('manual WhatsApp from admin', () => {
  let app;
  before(async () => { app = await startTestApp(); await app.login(); });
  after(() => app.close());
  test('pending: wa.me link with the payment link; confirmed: with the manage link', async () => {
    const b = await app.book(app.slot(2, 10).id, { mobile: '+971 50 987 6543' });
    const id = app.dbBooking(b.body.reference).id;
    const r = await app.call('POST', `/api/admin/bookings/${id}/whatsapp`, {}, { admin: true });
    assert.equal(r.status, 200);
    assert.match(r.body.url, /^https:\/\/wa\.me\/971509876543\?text=/);
    const text = decodeURIComponent(r.body.url.split('text=')[1]);
    assert.match(text, /pay\.html\?ref=/);
    assert.match(text, /يرجى إكمال الدفع/);
    assert.ok(app.dbBooking(b.body.reference).lock_expires > app.ctx.now() + 20 * HOUR, 'hold extended');
    await app.pay(b);
    const c = decodeURIComponent((await app.call('POST', `/api/admin/bookings/${id}/whatsapp`, {}, { admin: true })).body.url.split('text=')[1]);
    assert.match(c, /confirmed/);
    assert.match(c, /manage\.html\?ref=/);
  });
});

describe('no WhatsApp API', () => {
  test('nothing is logged for WhatsApp when the API is not set up', async () => {
    const app = await startTestApp({ whatsapp: { logWhenOff: false } });
    try {
      const b = await app.book(app.slot(2, 10).id);
      await app.pay(b);
      assert.equal(app.ctx.db.prepare("SELECT COUNT(*) n FROM outbox WHERE channel='whatsapp'").get().n, 0);
    } finally { app.close(); }
  });
});

test('a malformed cookie does not crash the server', async () => {
  const app = await startTestApp();
  try {
    const r = await app.call('GET', '/api/config', undefined, { headers: { Cookie: 'co_session=%' } });
    assert.equal(r.status, 200);
    assert.equal((await app.call('GET', '/api/config')).status, 200);
  } finally { await app.close(); }
});

test('one mobile number cannot hold more than 2 unpaid bookings', async () => {
  const app = await startTestApp();
  try {
    const hold = (n) => app.book(app.slot(2, 10 + n).id, { mobile: '+971501234567' });
    assert.equal((await hold(0)).status, 201);
    assert.equal((await hold(1)).status, 201);
    assert.equal((await hold(2)).status, 429);
    // a different number is not affected
    assert.equal((await app.book(app.slot(2, 13).id, { mobile: "+971509999999" })).status, 201);
  } finally { await app.close(); }
});

test('logout and password change end every other admin session', async () => {
  const app = await startTestApp();
  try {
    const signIn = async () => {
      const r = await fetch(app.base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@test.local', password: 'TestPass12345' }) });
      return r.headers.get('set-cookie').split(';')[0];
    };
    const me = async (c) => (await fetch(app.base + '/api/admin/me', { headers: { Cookie: c } })).status;
    const a = await signIn(), b = await signIn();
    assert.equal(await me(a), 200);
    assert.equal(await me(b), 200);
    // password change: this browser stays signed in (gets a new cookie), the other is out
    const r = await fetch(app.base + '/api/admin/password', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: a, 'X-Requested-With': 'co' }, body: JSON.stringify({ current: 'TestPass12345', password: 'NewPass123456' }) });
    assert.equal(r.status, 200);
    const a2 = r.headers.get('set-cookie').split(';')[0];
    assert.equal(await me(b), 401);
    assert.equal(await me(a), 401);
    assert.equal(await me(a2), 200);
    // logout from one device signs out all
    await fetch(app.base + '/api/admin/logout', { method: 'POST', headers: { Cookie: a2, 'X-Requested-With': 'co' } });
    assert.equal(await me(a2), 401);
  } finally { await app.close(); }
});

test('admin can reschedule a past appointment to the future, then cancel and refund it; the client cannot', async () => {
  const app = await startTestApp();
  try {
    await app.login();
    const b = await app.book(app.slot(2, 10).id); await app.pay(b);
    const id = app.ctx.db.prepare('SELECT id FROM bookings WHERE reference=?').get(b.body.reference).id;
    app.clock.advance(3 * 24 * 3600 * 1000); // the appointment is now in the past
    await app.login();
    assert.equal((await app.call('POST', `/api/admin/bookings/${id}/refund/approve`, {}, { admin: true })).status, 409, 'no refund for a past appointment');
    const client = await app.call('POST', `/api/manage/${b.body.reference}/reschedule`, { t: b.body.token, slotId: app.slot(6, 10).id });
    assert.ok([403, 409].includes(client.status), 'client is refused');
    const moved = await app.call('POST', `/api/admin/bookings/${id}/reschedule`, { slotId: app.slot(6, 10).id }, { admin: true });
    assert.equal(moved.status, 200);
    assert.equal((await app.call('POST', `/api/admin/bookings/${id}/refund/approve`, {}, { admin: true })).status, 200);
    assert.equal(app.ctx.db.prepare('SELECT status FROM bookings WHERE id=?').get(id).status, 'refunded');
  } finally { await app.close(); }
});
