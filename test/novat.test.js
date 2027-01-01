import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';
import { stripVat } from '../src/policies.js';
import { renderInvoicePdf } from '../src/invoice.js';

test('with VAT not applicable: no VAT on bookings, invoice says so, texts are updated', async () => {
  const app = await startTestApp({ vat0: true });
  try {
    await app.login();
    const b = await app.book(app.slot(3, 10).id); await app.pay(b);
    const row = app.ctx.db.prepare('SELECT b.net,b.vat,b.total,i.vat_rate FROM bookings b JOIN invoices i ON i.booking_id=b.id WHERE b.reference=?').get(b.body.reference);
    assert.deepEqual({ ...row }, { net: 300, vat: 0, total: 300, vat_rate: 0 });
    const inv = app.ctx.db.prepare('SELECT * FROM invoices').get();
    const pdf = renderInvoicePdf({ ...inv, reference: b.body.reference }, {}).toString('latin1');
    assert.match(pdf, /Invoice/); assert.doesNotMatch(pdf, /Tax Invoice|TAX INVOICE/);

    for (const lang of ['en', 'ar']) for (const doc of ['terms', 'refund', 'delivery', 'privacy']) {
      const t = (await app.call('GET', `/api/terms?doc=${doc}&lang=${lang}`)).body;
      const text = JSON.stringify(t);
      assert.doesNotMatch(text, /5% VAT|including VAT|tax invoice|5%|الضريبية|شاملاً ضريبة/, `${doc}/${lang}`);
    }
    const terms = JSON.stringify((await app.call('GET', '/api/terms?doc=terms&lang=en')).body);
    assert.match(terms, /VAT is not applicable/);
    assert.match(JSON.stringify((await app.call('GET', '/api/terms?doc=terms&lang=ar')).body), /ضريبة القيمة المضافة غير مطبقة/);

    // supplier VAT is part of the cost when the business is not VAT-registered
    await app.call('POST', '/api/admin/expenses', { date: '2026-10-19', category: 'Rent', net: 100, vat: 5, method: 'bank' }, { admin: true });
    const r = (await app.call('GET', '/api/admin/reports?from=2026-10-01&to=2026-10-31', undefined, { admin: true })).body;
    assert.equal(r.pl.totalExpenses, 105);
    assert.equal(r.bs.vatPayable, 0);
    assert.equal(r.bs.check, 0);
  } finally { await app.close(); }
});

test('stripVat rewrites old stored wording, English and Arabic', () => {
  assert.equal(stripVat('2. Prices and VAT\nPrices are in UAE Dirhams (AED) and include VAT at 5%. A tax invoice is issued after payment.'), '2. Prices\nPrices are in UAE Dirhams (AED). VAT is not applicable. An invoice is issued after payment.');
  assert.equal(stripVat('the full amount you paid (including VAT) is returned'), 'the full amount you paid is returned');
  assert.equal(stripVat('الأسعار بالدرهم الإماراتي وتشمل ضريبة القيمة المضافة بنسبة 5%. تصدر الفاتورة الضريبية بعد الدفع.'), 'الأسعار بالدرهم الإماراتي. ضريبة القيمة المضافة غير مطبقة. تصدر الفاتورة بعد الدفع.');
});
