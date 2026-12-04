import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from './helpers.js';

describe('legal pages for the payment provider', () => {
  let app;
  before(async () => { app = await startTestApp(); await app.login(); });
  after(() => app.close());

  test('terms, privacy, refund and delivery pages exist in English and Arabic', async () => {
    for (const doc of ['terms', 'privacy', 'refund', 'delivery']) {
      const en = (await app.call('GET', `/api/terms?doc=${doc}&lang=en`)).body.text;
      const ar = (await app.call('GET', `/api/terms?doc=${doc}&lang=ar`)).body.text;
      assert.ok(en.length > 300 && /[A-Za-z]/.test(en), doc);
      assert.ok(ar.length > 300 && /[؀-ۿ]/.test(ar), doc);
      assert.notEqual(en, ar);
    }
    assert.match((await app.call('GET', '/api/terms?doc=refund')).body.text, /^Cancellation & Refund Policy/);
    assert.match((await app.call('GET', '/api/terms?doc=nope')).body.text, /^Terms/); // unknown doc falls back to terms
  });

  test('admin can edit a policy and the licence; the public contact info shows the licence', async () => {
    const r = await app.call('PUT', '/api/admin/settings', { refund_text: 'Refund Policy\n\n1. Test\nEdited policy text here.', trade_license: 'DED 123456' }, { admin: true });
    assert.equal(r.status, 200);
    assert.match((await app.call('GET', '/api/terms?doc=refund')).body.text, /Edited policy/);
    assert.equal((await app.call('GET', '/api/contact')).body.license, 'DED 123456');
    assert.equal((await app.call('PUT', '/api/admin/settings', { privacy_text: 'x' }, { admin: true })).status, 400);
  });
});
