import { financeView } from '/js/finance.js';
import { resetCard } from '/js/reset.js';
import { api, h, $, clear, toast, badge, fmtRange, fmtStamp, fmtTime, dow, dayLabel, dateKey, money, DAY, HOUR } from '/js/common.js';

const app = $('#app'), dlg = $('#dlg'), nav = $('#nav');
const S = { me: null, tab: 'dashboard', weekStart: null, cfg: null };
const TABS = [['dashboard', 'Dashboard'], ['calendar', 'Calendar'], ['bookings', 'Bookings'], ['refunds', 'Cancellations'], ['invoices', 'Invoices'], ['finance', 'Finance'], ['services', 'Prices'], ['settings', 'Settings'], ['admins', 'Admins'], ['messages', 'Messages']];
const shown = new Set();
let pollTimer;

const A = (m, p, b) => api(m, `/api/admin${p}`, b);
const mondayOf = (ts) => ts - ((new Date(ts + 4 * HOUR).getUTCDay() + 6) % 7) * DAY;
const run = async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok); return r; } catch (e) { toast(e.message, 5000); return null; } };

boot();
async function boot() {
  try { S.me = (await A('GET', '/me')).admin; } catch { return loginView(); }
  S.cfg = await api('GET', '/api/config');
  S.weekStart = mondayOf(S.cfg.today) + (new Date(S.cfg.today + 4 * HOUR).getUTCDay() === 0 ? 7 * DAY : 0);
  nav.replaceChildren(h('span', { class: 'small' }, S.me.email, ' '), h('button', { class: 'btn alt sm', onclick: async () => { await A('POST', '/logout', {}); location.reload(); } }, 'Sign out'));
  go(location.hash.slice(1) || 'dashboard');
  clearInterval(pollTimer); pollTimer = setInterval(reminders, 60000); reminders();
}
function loginView() {
  const err = h('div', { class: 'alert bad hide', role: 'alert' });
  app.replaceChildren(h('div', { class: 'card' }, h('h1', {}, 'Admin sign in'),
    h('form', { onsubmit: async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target));
      try { await A('POST', '/login', v); boot(); } catch (x) { err.textContent = x.message; err.classList.remove('hide'); } } },
      h('label', {}, 'Email'), h('input', { name: 'email', type: 'email', autocomplete: 'username', required: true }),
      h('label', {}, 'Password'), h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true }), err,
      h('p', {}, h('button', { class: 'btn block' }, 'Sign in')))));
}
async function reminders() {
  const r = await A('GET', '/reminders').catch(() => null);
  if (!r) return;
  for (const b of r.bookings) {
    if (shown.has(b.id)) continue;
    shown.add(b.id);
    if (dlg.open) continue;
    dlg.replaceChildren(h('div', { class: 'dlg' }, h('h2', {}, `⏰ Appointment within ${r.hours} hours`), h('p', {}, h('b', {}, b.customer_name), ` · ${b.service_name}`), h('p', {}, fmtRange(b.start, b.end)), h('p', { class: 'small' }, `${b.mobile} · ${b.email}`),
      h('p', {}, h('button', { class: 'btn', onclick: () => dlg.close() }, 'OK'), ' ', h('button', { class: 'btn alt', onclick: () => { dlg.close(); detail(b.id); } }, 'Open'))));
    dlg.showModal();
  }
}
function go(tab) {
  S.tab = tab; history.replaceState(null, '', `#${tab}`);
  const tabs = h('div', { class: 'tabs' }, TABS.map(([k, l]) => h('button', { class: S.tab === k ? 'on' : '', onclick: () => go(k) }, l)));
  const body = h('div', { id: 'body' }, 'Loading…');
  app.replaceChildren(tabs, body);
  VIEWS[tab]?.(body);
}
const refresh = () => go(S.tab);
function modal(...kids) { dlg.replaceChildren(h('div', { class: 'dlg' }, ...kids, h('p', { class: 'right' }, h('button', { class: 'btn alt sm', onclick: () => dlg.close() }, 'Close')))); if (!dlg.open) dlg.showModal(); }

const VIEWS = {
  async dashboard(el) {
    const d = await A('GET', '/dashboard');
    const max = Math.max(1, ...d.days.map((x) => x.count));
    clear(el).append(h('p', { class: 'right' }, h('a', { class: 'btn alt sm', href: '/api/admin/export.xlsx', download: '' }, 'Export to Excel (all data)')),
      h('div', { class: 'kpis' },
      h('div', { class: 'kpi big' }, h('b', {}, d.confirmed), 'Confirmed bookings'), h('div', { class: 'kpi' }, h('b', {}, d.upcoming), 'Upcoming'), h('div', { class: 'kpi' }, h('b', {}, d.today), 'Today'),
      h('div', { class: 'kpi' }, h('b', {}, d.pending), 'Awaiting payment'), d.postpaidDue ? h('div', { class: 'kpi' }, h('b', {}, money(d.postpaidDueTotal)), `Post-paid, to collect (${d.postpaidDue})`) : '', h('div', { class: 'kpi' }, h('b', {}, money(d.revenue.total)), 'Paid revenue')),
      h('div', { class: 'card' }, h('h2', {}, 'Confirmed per day, next 14 days'), h('div', { class: 'bars' }, d.days.map((x) => { const b = h('div', { title: `${x.label}: ${x.count}` }); b.style.height = `${(x.count / max) * 100}%`; return b; })),
        h('div', { class: 'small muted' }, `${d.days[0].label} → ${d.days[13].label}`)),
      h('div', { class: 'card' }, h('h2', {}, 'Next appointments'), d.next.length ? h('div', { class: 'tablewrap' }, bookingTable(d.next)) : h('p', { class: 'muted' }, 'None scheduled.')));
  },

  async calendar(el) {
    const days = Array.from({ length: 6 }, (_, i) => S.weekStart + i * DAY);
    const slots = (await A('GET', `/calendar?from=${dateKey(S.weekStart)}&to=${dateKey(S.weekStart + 7 * DAY)}`)).slots;
    const now = Date.now();
    const cellFor = (s) => {
      if (!s) return h('span', { class: 'cell none' });
      const b = s.booking;
      const cls = b ? (b.status === 'refund_requested' ? 'refund' : b.payment_status === 'paid' ? 'paid' : 'pending') : s.blocked ? 'blocked' : 'free';
      return h('button', { class: `cell ${cls}${s.end < now ? ' past' : ''}`, onclick: () => (b ? detail(b.id) : slotMenu(s)) },
        b ? [h('div', {}, b.customer_name.split(' ')[0]), h('small', {}, b.service_kind === 'online' ? 'Online' : 'Office')] : s.blocked ? 'Blocked' : '+');
    };
    const grid = h('div', { class: 'grid' }, h('div', { class: 'h' }, ''), days.map((d) => h('div', { class: 'h' }, dow(d), h('br'), dayLabel(d))));
    for (let hr = S.cfg.workStart; hr < S.cfg.workEnd; hr++) {
      grid.append(h('div', { class: 't' }, `${String(hr).padStart(2, '0')}:00`));
      for (const d of days) grid.append(hr === S.cfg.lunchStart ? h('div', { class: 'lunch' }, 'Lunch') : h('div', {}, cellFor(slots.find((x) => x.start === d + hr * HOUR))));
    }
    const mob = h('div', { class: 'mob' }, days.map((d) => h('div', { class: 'card' }, h('h3', {}, `${dow(d)} ${dayLabel(d)}`),
      h('div', { class: 'slotlist' }, slots.filter((s) => s.start >= d && s.start < d + DAY).map((s) => { const c = cellFor(s); c.style.minHeight = '56px'; return c; })))));
    clear(el).append(
      h('div', { class: 'weekbar' }, h('button', { class: 'btn alt sm', onclick: () => { S.weekStart -= 7 * DAY; refresh(); } }, '‹ Prev'), h('b', {}, `${dayLabel(days[0])} – ${dayLabel(days[5])}`),
        h('button', { class: 'btn alt sm', onclick: () => { S.weekStart = mondayOf(S.cfg.today); refresh(); } }, 'Today'), h('button', { class: 'btn alt sm', onclick: () => { S.weekStart += 7 * DAY; refresh(); } }, 'Next ›')),
      h('div', { class: 'legend' }, [['#bbf7d0', 'Paid'], ['#fde68a', 'Awaiting payment'], ['#c7d2fe', 'Refund requested'], ['#d9dce4', 'Blocked'], ['#eef3ff', 'Free']].map(([c, l]) => { const i = h('i'); i.style.background = c; return h('span', {}, i, l); })),
      mob, grid);
  },

  async bookings(el) {
    let status = 'all', q = '';
    const box = h('div', { class: 'tablewrap' });
    const load = async () => { const r = await A('GET', `/bookings?status=${status}&q=${encodeURIComponent(q)}`); box.replaceChildren(r.bookings.length ? bookingTable(r.bookings) : h('p', { class: 'muted' }, 'No bookings.')); };
    clear(el).append(h('div', { class: 'row' },
      h('select', { onchange: (e) => { status = e.target.value; load(); } }, ['all', 'postpaid_due', 'confirmed', 'pending', 'refund_requested', 'refunded', 'expired', 'cancelled'].map((s) => h('option', { value: s }, s === 'postpaid_due' ? 'post-paid: to collect' : s.replace('_', ' ')))),
      h('input', { type: 'search', placeholder: 'Search name, email, mobile, ref', oninput: (e) => { q = e.target.value; clearTimeout(load.t); load.t = setTimeout(load, 250); } }),
      h('button', { class: 'btn', onclick: () => newBooking() }, '+ New booking')), box);
    load();
  },

  async refunds(el) {
    const r = await A('GET', '/bookings?status=refund_requested');
    clear(el).append(h('h2', {}, 'Cancellation requests'), r.bookings.length ? h('div', { class: 'tablewrap' }, bookingTable(r.bookings, true)) : h('p', { class: 'muted' }, 'No pending cancellation requests.'));
  },

  async invoices(el) {
    const r = await A('GET', '/invoices');
    clear(el).append(h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Invoice', 'Date', 'Customer', 'Net', 'VAT', 'Total', 'Status', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, r.invoices.map((i) => h('tr', {}, h('td', {}, i.number), h('td', {}, fmtStamp(i.issued_at)), h('td', {}, i.customer_name), h('td', {}, money(i.net)), h('td', {}, money(i.vat)), h('td', {}, money(i.total)), h('td', {}, badge(i.status)),
        h('td', {}, h('a', { href: `/api/admin/invoices/${i.id}/pdf`, target: '_blank', rel: 'noopener' }, 'PDF'), i.credit_note_number ? [' · ', h('a', { href: `/api/admin/invoices/${i.id}/credit-note.pdf`, target: '_blank', rel: 'noopener' }, 'Credit note')] : null))))),
      !r.invoices.length ? h('p', { class: 'muted' }, 'Invoices appear here once customers have paid.') : null));
  },

  finance: (el) => financeView(el, S.cfg),

  async services(el) {
    const r = await A('GET', '/services');
    const rowFor = (s) => { const price = h('input', { type: 'number', min: 0, step: '0.01', value: s.price }); const name = h('input', { value: s.name }); const act = h('input', { type: 'checkbox', checked: !!s.active });
      return h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Name'), name), h('div', {}, h('label', {}, `Price (\u20C3, ${S.cfg.vatRate > 0 ? (S.cfg.pricesIncludeVat ? 'VAT incl.' : 'before VAT') : 'VAT not applicable'})`), price)),
        h('label', { class: 'terms' }, act, h('span', {}, 'Active (shown to customers)')), h('p', {}, h('button', { class: 'btn', onclick: () => run(() => A('PUT', `/services/${s.id}`, { name: name.value, price: price.value, active: act.checked }), 'Saved') }, `Save ${s.name}`))); };
    clear(el).append(h('h2', {}, 'Services & prices'), h('p', { class: 'muted' }, 'Changes apply to new bookings only. Existing bookings keep the price they were booked at.'), ...r.services.map(rowFor));
  },

  async settings(el) {
    const r = await A('GET', '/settings'); const s = r.settings;
    const fields = [['company_name', 'Company name'], ['company_name_ar', 'Company name (Arabic)'], ['company_address', 'Address'], ['company_trn', 'Tax Registration Number (TRN)'], ['owner_name', 'Owner name'], ['owner_email', 'Admin notification email (new & modified bookings)'], ['contact_phone', 'Contact phone / WhatsApp (shown to clients)'], ['contact_email', 'Contact email (shown to clients)'], ['trade_license', 'Trade licence number & authority (shown in footer)'], ['facebook', 'Instagram'], ['vat_rate', 'VAT %'],
      ['work_start', 'Day starts (hour)'], ['work_end', 'Day ends (hour)'], ['lunch_start', 'Lunch hour (-1 = none)'], ['lock_minutes', 'Slot lock (minutes)'], ['free_reschedule_hours', 'Client changes allowed until (hours before)'], ['cancel_hours', 'Client cancellation allowed until (hours before)'], ['max_changes', 'Max client changes per booking'], ['payment_link_hours', 'Payment link valid for (hours)'], ['offline_hold_hours', 'Bank transfer / cash: hold time (hours)'], ['bank_name', 'Bank name (for transfers)'], ['bank_account_name', 'Account name (for transfers)'], ['bank_iban', 'IBAN (for transfers)'], ['change_window_days', 'Within (calendar days)'],
      ['reminder_hours', 'Admin reminder (hours before)'], ['slot_days', 'Booking window (days)'], ['zoom_link', 'Default Zoom link'], ['closed_days', 'Closed weekdays (0=Sun, comma separated)']];
    const inputs = Object.fromEntries(fields.map(([k]) => [k, h('input', { value: Array.isArray(s[k]) ? s[k].join(',') : s[k] ?? '' })]));
    inputs.company_name_ar.dir = 'rtl';
    const inc = h('input', { type: 'checkbox', checked: !!s.prices_include_vat });
    const payBank = h('input', { type: 'checkbox', checked: !!s.pay_bank }), payCash = h('input', { type: 'checkbox', checked: !!s.pay_cash });
    const terms = h('textarea', { rows: 14, value: s.terms_text || '' });
    const termsAr = h('textarea', { rows: 14, value: s.terms_text_ar || '', dir: 'rtl', lang: 'ar' });
    const POL = [['privacy', 'Privacy Policy'], ['refund', 'Cancellation & Refund Policy'], ['delivery', 'Service Delivery & Secure Payment']];
    const pol = Object.fromEntries(POL.flatMap(([d]) => [[`${d}_text`, h('textarea', { rows: 10, value: s[`${d}_text`] || '' })], [`${d}_text_ar`, h('textarea', { rows: 10, value: s[`${d}_text_ar`] || '', dir: 'rtl', lang: 'ar' })]]));
    const polUi = POL.flatMap(([d, l]) => [h('label', {}, `${l} (English)`), pol[`${d}_text`], h('label', {}, `${l} (Arabic)`), pol[`${d}_text_ar`], h('p', { class: 'small muted' }, 'Preview: ', h('a', { href: `/terms.html?doc=${d}&lang=en`, target: '_blank', rel: 'noopener' }, 'English'), ' · ', h('a', { href: `/terms.html?doc=${d}&lang=ar`, target: '_blank', rel: 'noopener' }, 'العربية'))]);
    clear(el).append(h('div', { class: 'card' }, h('h2', {}, 'Settings'), h('div', { class: 'row' }, fields.map(([k, l]) => h('div', {}, h('label', {}, l), inputs[k]))),
      S.cfg.vatRate > 0 ? h('label', {}, inc, ' Listed prices already include VAT') : '',
      h('label', {}, payBank, ' Clients can choose bank transfer (shown only when an IBAN is filled in)'), h('label', {}, payCash, ' Clients can choose cash at the office (office sessions only)'),
      h('label', {}, 'Terms & Conditions (shown to clients, who must accept before payment)'), terms,
      h('label', {}, 'Terms & Conditions in Arabic (shown on the Arabic pages)'), termsAr,
      ...polUi,
      h('p', { class: 'small muted' }, 'Blank line between sections; the first line of each section is its heading. Preview: ', h('a', { href: '/terms.html?lang=en', target: '_blank', rel: 'noopener' }, 'English'), ' · ', h('a', { href: '/terms.html?lang=ar', target: '_blank', rel: 'noopener' }, 'العربية')),
      h('p', {}, h('button', { class: 'btn', onclick: () => run(async () => { await A('PUT', '/settings', { ...Object.fromEntries(fields.map(([k]) => [k, inputs[k].value])), prices_include_vat: inc.checked, pay_bank: payBank.checked, pay_cash: payCash.checked, terms_text: terms.value, terms_text_ar: termsAr.value, ...Object.fromEntries(Object.entries(pol).map(([k, e]) => [k, e.value])) }); S.cfg = await api('GET', '/api/config'); await A('POST', '/slots/generate', {}); }, 'Settings saved') }, 'Save settings'))),
      h('div', { class: 'card' }, h('h2', {}, 'Integrations'), h('dl', { class: 'kv' },
        h('dt', {}, 'Payments'), h('dd', {}, r.provider === 'ngenius' ? (r.ngeniusSandbox ? 'Network International N-Genius – SANDBOX (test cards only)' : 'Network International N-Genius (live card payments)') : r.provider === 'ziina' ? (r.ziinaTest ? 'Ziina – TEST mode (no real charges)' : 'Ziina (live card payments)') : r.provider === 'stripe' ? 'Stripe (live cards)' : 'Demo (simulated) – set PAYMENT_PROVIDER=ngenius'),
        h('dt', {}, 'Email (SMTP)'), h('dd', {}, r.smtpConfigured ? 'Configured' : 'Not configured – emails are only logged', ' ', h('button', { class: 'btn alt sm', onclick: () => run(async () => { const t = await A('POST', '/test-email', {}); toast(t.status === 'sent' ? `Test email sent to ${t.to}` : `Not sent to ${t.to}: ${t.error}`, 6000); }) }, 'Send test email')),
        h('dt', {}, 'WhatsApp'), h('dd', {}, r.whatsappConfigured ? 'Automatic (Business API)' : 'Manual – use the WhatsApp buttons in each booking'),
        h('dt', {}, 'Calendar feed'), h('dd', {}, h('input', { readonly: true, value: r.feedUrl, onfocus: (e) => e.target.select() }), h('div', { class: 'small muted' }, 'Subscribe to this URL in Zoho Calendar, Outlook or Google Calendar (confirmed bookings, with 2h reminder).')))));
    el.append(resetCard());
  },

  async admins(el) {
    const r = await A('GET', '/admins');
    const f = h('form', { onsubmit: async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); if (await run(() => A('POST', '/admins', v), 'Admin added')) refresh(); } },
      h('div', { class: 'row' }, h('input', { name: 'email', type: 'email', placeholder: 'Email', required: true }), h('input', { name: 'name', placeholder: 'Name' }), h('input', { name: 'password', type: 'password', placeholder: 'Password (10+ chars, letters & numbers)', required: true })), h('p', {}, h('button', { class: 'btn' }, 'Add admin')));
    const pw = h('form', { onsubmit: async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); if (await run(() => A('POST', '/password', v), 'Password changed')) e.target.reset(); } },
      h('div', { class: 'row' }, h('input', { name: 'current', type: 'password', placeholder: 'Current password', required: true }), h('input', { name: 'password', type: 'password', placeholder: 'New password', required: true })), h('p', {}, h('button', { class: 'btn alt' }, 'Change my password')));
    clear(el).append(h('div', { class: 'card' }, h('h2', {}, 'Admin users'), h('table', {}, h('tbody', {}, r.admins.map((a) => h('tr', {}, h('td', {}, a.email), h('td', {}, a.name), h('td', {}, a.id === S.me.id ? 'you' : h('button', { class: 'btn danger sm', onclick: async () => { if (confirm(`Remove ${a.email}?`) && await run(() => A('DELETE', `/admins/${a.id}`), 'Removed')) refresh(); } }, 'Remove')))))), f), h('div', { class: 'card' }, h('h2', {}, 'Password'), pw));
  },

  async messages(el) {
    const r = await A('GET', '/outbox?limit=150');
    clear(el).append(h('p', { class: 'muted' }, 'Every email the system sent (and automatic WhatsApp messages, if the WhatsApp Business API is set up).'), h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['When', 'Channel', 'To', 'Subject', 'Status'].map((x) => h('th', {}, x)))),
      h('tbody', {}, r.messages.map((m) => h('tr', {}, h('td', {}, fmtStamp(m.ts)), h('td', {}, m.channel), h('td', {}, m.to_addr), h('td', {}, m.subject), h('td', {}, badge(m.status === 'sent' ? 'confirmed' : m.status === 'failed' ? 'cancelled' : 'pending'), m.error ? h('div', { class: 'small muted' }, m.error) : null)))))));
  },
};

function bookingTable(list, withRefundActions) {
  return h('table', {}, h('thead', {}, h('tr', {}, ['Ref', 'Customer', 'When', 'Service', 'Total', 'Status', ''].map((x) => h('th', {}, x)))),
    h('tbody', {}, list.map((b) => h('tr', {}, h('td', {}, b.reference), h('td', {}, b.customer_name, h('div', { class: 'small muted' }, b.mobile)), h('td', {}, fmtStamp(b.start)), h('td', {}, b.service_name), h('td', {}, money(b.total)), h('td', {}, badge(b.status), ' ', badge(b.payment_status)),
      h('td', {}, h('button', { class: 'btn alt sm', onclick: () => detail(b.id) }, 'Open'),
        withRefundActions ? [' ', h('button', { class: 'btn ok sm', onclick: () => approve(b) }, 'Approve'), ' ', h('button', { class: 'btn danger sm', onclick: () => reject(b) }, 'Reject')] : null)))));
}
function discountBox(b) {
  const pct = h('input', { type: 'number', min: 0, max: 100, step: '0.01', value: b.discount_pct || 0, class: 'narrow' });
  return h('span', {}, pct, ' ', h('button', { class: 'btn alt sm', onclick: async () => {
    const v = Number(pct.value);
    if (!(v >= 0 && v <= 100)) return toast('Enter a discount between 0 and 100.');
    if (v === 100 && !confirm('A 100% discount confirms this booking free of charge, with no payment. Continue?')) return;
    const r = await run(() => A('POST', `/bookings/${b.id}/discount`, { percent: v }), v === 100 ? 'Booking confirmed free of charge' : 'Discount applied');
    if (r) { dlg.close(); refresh(); if (r.booking.status === 'pending') detail(b.id); }
  } }, 'Apply'), h('span', { class: 'small muted' }, ' 0-100%. Re-send the payment link after changing it.'));
}
async function approve(b) { if (confirm(`Are you sure you want to cancel?\n\nThis cancels ${b.reference} and refunds AED ${Number(b.total).toFixed(2)} to ${b.customer_name}.`) && await run(() => A('POST', `/bookings/${b.id}/refund/approve`, {}), 'Refund approved')) { dlg.close(); refresh(); } }
async function reject(b) { if (await run(() => A('POST', `/bookings/${b.id}/refund/reject`, {}), 'Refund rejected')) { dlg.close(); refresh(); } }

const deliveryText = (d) => !d ? '' : d.status === 'sent' ? `Email sent to ${d.email}.` : d.status === 'none' ? 'No email on this booking (WhatsApp only).' : `EMAIL NOT SENT to ${d.email}: ${d.error || d.status}`;
const PM_LABEL = { card: 'Card', bank_transfer: 'Bank transfer', cash: 'Cash' };
function markPaidDialog(b) {
  const method = h('select', {}, Object.entries(PM_LABEL).map(([v, l]) => h('option', { value: v, selected: v === (PM_LABEL[b.payment_method] ? b.payment_method : 'cash') }, l)));
  const ref = h('input', { placeholder: 'e.g. bank transfer reference / receipt no. (optional)', maxlength: 60 });
  modal(h('h2', {}, `Mark ${b.reference} as paid`),
    h('p', { class: 'muted' }, `${b.customer_name} · ${money(b.total)}. This confirms the booking, issues the invoice and notifies the client.`),
    h('label', {}, 'Paid by'), method, h('label', {}, 'Reference'), ref,
    h('p', {}, h('button', { class: 'btn ok', onclick: async () => {
      if (!confirm(`Confirm payment of AED ${Number(b.total).toFixed(2)} by ${PM_LABEL[method.value].toLowerCase()} for ${b.reference}?`)) return;
      if (await run(() => A('POST', `/bookings/${b.id}/mark-paid`, { method: method.value, reference: ref.value }), 'Marked paid')) { dlg.close(); refresh(); }
    } }, 'Confirm payment')));
}

async function detail(id) {
  const r = await run(() => A('GET', `/bookings/${id}`)); if (!r) return;
  const b = r.booking;
  const link = h('input', { value: b.meeting_link || '', placeholder: 'https://…' }), notes = h('textarea', { rows: 2 }, b.admin_notes || '');
  const name = h('input', { value: b.customer_name }), mobile = h('input', { value: b.mobile }), email = h('input', { value: b.email });
  const save = () => A('PATCH', `/bookings/${id}`, { customer_name: name.value, mobile: mobile.value, email: email.value.trim(), meeting_link: link.value, admin_notes: notes.value });
  const btns = [h('button', { class: 'btn', onclick: async () => { if (await run(save, 'Saved')) refresh(); } }, 'Save changes')];
  if (['confirmed', 'pending'].includes(b.status)) btns.push(h('button', { class: 'btn alt', onclick: () => reschedulePicker(b) }, 'Reschedule'));
  if (['pending', 'confirmed', 'refund_requested'].includes(b.status)) btns.push(h('button', { class: 'btn wa', onclick: async () => {
    const w = window.open('about:blank', '_blank'); // open now so the browser does not block it
    const r = await run(async () => { await save(); return A('POST', `/bookings/${id}/whatsapp`, {}); });
    if (r && w) w.location.href = r.url; else if (r) location.href = r.url; else w?.close();
    if (r) refresh();
  } }, b.status === 'pending' ? 'Send link by WhatsApp' : 'WhatsApp client'));
  if (b.status === 'pending') btns.push(h('button', { class: 'btn', onclick: async () => { const r = await run(async () => { await save(); return A('POST', `/bookings/${id}/payment-link`, {}); }); if (r) { toast(`Payment link ready (valid until ${fmtStamp(r.booking.lock_expires)}, copied). ${deliveryText(r.delivery)}`, 12000); try { await navigator.clipboard.writeText(r.payUrl); } catch { /* clipboard blocked */ } refresh(); } } }, 'Send payment link'));
  if (b.status === 'pending') btns.push(h('button', { class: 'btn ok', onclick: () => markPaidDialog(b) }, 'Mark paid'), h('button', { class: 'btn danger', onclick: async () => { if (confirm('Are you sure you want to cancel?') && await run(() => A('POST', `/bookings/${id}/cancel`, {}), 'Cancelled')) { dlg.close(); refresh(); } } }, 'Cancel'));
  if (b.status === 'pending') btns.push(h('button', { class: 'btn alt', onclick: async () => {
    if (!confirm(`Accept ${b.reference} as post-paid?\n\nThe booking is confirmed now and ${b.customer_name} pays AED ${Number(b.total).toFixed(2)} after the service.`)) return;
    if (await run(() => A('POST', `/bookings/${id}/postpaid`, {}), 'Accepted as post-paid')) { dlg.close(); refresh(); }
  } }, 'Accept as post-paid'));
  if (b.status === 'confirmed' && b.payment_status === 'unpaid') btns.push(h('button', { class: 'btn ok', onclick: () => markPaidDialog(b) }, 'Service done: mark paid'), h('button', { class: 'btn danger', onclick: async () => { if (confirm('Are you sure you want to cancel?') && await run(() => A('POST', `/bookings/${id}/cancel`, {}), 'Cancelled')) { dlg.close(); refresh(); } } }, 'Cancel'));
  if (b.status === 'refund_requested') btns.push(h('button', { class: 'btn ok', onclick: () => approve(b) }, 'Approve cancellation'), h('button', { class: 'btn danger', onclick: () => reject(b) }, 'Reject'));
  if (b.status === 'confirmed' && b.payment_status === 'paid') btns.push(h('button', { class: 'btn danger', onclick: () => approve(b) }, 'Cancel & return payment'));
  modal(h('h2', {}, b.reference, ' ', badge(b.status), ' ', badge(b.payment_status)),
    h('dl', { class: 'kv' }, h('dt', {}, 'When'), h('dd', {}, fmtRange(b.start, b.end)), h('dt', {}, 'Service'), h('dd', {}, `${b.service_name}${b.platform ? ' · ' + b.platform : ''}`), h('dt', {}, 'Total'), h('dd', {}, money(b.total), b.discount_pct > 0 ? ` (${b.discount_pct}% off ${money(b.list_total)})` : ''), ...(['pending', 'confirmed'].includes(b.status) && b.payment_status === 'unpaid' ? [h('dt', {}, 'Discount %'), h('dd', {}, discountBox(b))] : []), h('dt', {}, 'Payment method'), h('dd', {}, b.payment_method === 'postpaid' && b.payment_status === 'unpaid' ? 'Post-paid: client pays after the service' : PM_LABEL[b.payment_method] || b.payment_method || 'Card'),
      r.invoice ? [h('dt', {}, 'Invoice'), h('dd', {}, r.invoice.number, ' ', h('a', { href: `/api/admin/invoices/${r.invoice.id}/pdf`, target: '_blank', rel: 'noopener' }, 'PDF'))] : null,
      b.status === 'pending' && b.lock_expires ? [h('dt', {}, 'Pay by'), h('dd', {}, fmtStamp(b.lock_expires))] : null,
      h('dt', {}, 'Terms accepted'), h('dd', {}, b.terms_accepted_at ? fmtStamp(b.terms_accepted_at) : 'n/a (created by admin)'),
      b.refund_reason ? [h('dt', {}, 'Refund reason'), h('dd', {}, b.refund_reason)] : null),
    h('label', {}, 'Name'), name, h('div', { class: 'row' }, h('div', {}, h('label', {}, 'Mobile'), mobile), h('div', {}, h('label', {}, 'Email (optional)'), email)),
    h('label', {}, 'Meeting link (optional)'), link, h('label', {}, 'Internal notes'), notes, h('p', { class: 'row' }, btns),
    h('details', {}, h('summary', {}, 'History'), h('ul', { class: 'small' }, r.audit.map((a) => h('li', {}, `${fmtStamp(a.ts)} · ${a.actor} · ${a.action}${a.detail ? ' · ' + a.detail : ''}`)))));
}
async function reschedulePicker(b) {
  const from = dateKey(Math.max(S.cfg.today, Date.now()));
  const cal = (await A('GET', `/calendar?from=${from}&to=${dateKey(S.cfg.today + 42 * DAY)}`)).slots.filter((s) => !s.booking && !s.blocked && s.start > Date.now());
  const byDay = new Map(); for (const s of cal) { const k = dateKey(s.start); (byDay.get(k) || byDay.set(k, []).get(k)).push(s); }
  const sel = h('select', {}, [...byDay.keys()].map((k) => h('option', { value: k }, `${dow(byDay.get(k)[0].start)} ${dayLabel(byDay.get(k)[0].start)}`)));
  const list = h('div', { class: 'slotlist' });
  const fill = () => list.replaceChildren(...(byDay.get(sel.value) || []).map((s) => h('button', { class: 'slot', onclick: async () => { if (!confirm(`Move ${b.reference} (${b.customer_name})\nfrom ${fmtRange(b.start, b.end)}\nto ${fmtRange(s.start, s.end)}?\n\nThe client will be notified.`)) return; if (await run(() => A('POST', `/bookings/${b.id}/reschedule`, { slotId: s.id }), 'Rescheduled')) { dlg.close(); refresh(); } } }, `${fmtTime(s.start)}`)));
  sel.addEventListener('change', fill); fill();
  modal(h('h2', {}, `Reschedule ${b.reference}`), h('p', { class: 'muted' }, 'Admin can move bookings at any time, even past appointments (no 24h limit). The customer is notified. To refund a past appointment: move it to a future slot, then use "Cancel & return payment".'), sel, list);
}
function slotMenu(s) {
  modal(h('h2', {}, `${dow(s.start)} ${dayLabel(s.start)} ${fmtTime(s.start)}`), h('p', { class: 'row' },
    h('button', { class: 'btn', onclick: () => newBooking(s) }, '+ Book for a customer'),
    h('button', { class: 'btn alt', onclick: async () => { if (await run(() => A('POST', `/slots/${s.id}/block`, { blocked: !s.blocked }), s.blocked ? 'Slot opened' : 'Slot blocked')) { dlg.close(); refresh(); } } }, s.blocked ? 'Unblock slot' : 'Block slot (holiday / busy)')));
}
async function newBooking(slot) {
  const cal = slot ? [slot] : (await A('GET', `/calendar?from=${dateKey(Math.max(S.cfg.today, Date.now()))}&to=${dateKey(S.cfg.today + 28 * DAY)}`)).slots.filter((s) => !s.booking && !s.blocked && s.start > Date.now());
  const f = h('form', { onsubmit: async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); v.markPaid = v.markPaid === 'on'; v.serviceId = Number(v.serviceId); v.slotId = Number(v.slotId);
    const svc = S.cfg.services.find((x) => x.id === v.serviceId); if (svc?.kind !== 'online') delete v.platform;
    const r = await run(() => A('POST', '/bookings', v)); if (r) { toast(r.payUrl ? `Booking created – payment link copied. ${deliveryText(r.delivery)}` : r.booking.status === 'pending' ? 'Booking created – waiting for the client\'s payment (press Mark paid when received)' : 'Booking created and confirmed', 12000); if (r.payUrl) { try { await navigator.clipboard.writeText(r.payUrl); } catch { /* clipboard blocked */ } } dlg.close(); refresh(); } } },
    h('label', {}, 'Slot'), h('select', { name: 'slotId' }, cal.map((s) => h('option', { value: s.id }, `${dow(s.start)} ${dayLabel(s.start)} ${fmtTime(s.start)}`))),
    h('label', {}, 'Service'), h('select', { name: 'serviceId' }, S.cfg.services.map((x) => h('option', { value: x.id }, `${x.name} – ${money(x.total)}`))),
    h('label', {}, 'Platform (online only)'), h('select', { name: 'platform' }, S.cfg.platforms.map((p) => h('option', {}, p))),
    h('label', {}, 'Name'), h('input', { name: 'name', required: true }), h('label', {}, 'Mobile'), h('input', { name: 'mobile', required: true }), h('label', {}, 'Email (optional)'), h('input', { name: 'email', type: 'email' }),
    h('label', {}, 'Discount % (0-100, optional)'), h('input', { name: 'discountPct', type: 'number', min: 0, max: 100, step: '0.01', value: 0 }),
    h('label', {}, 'Payment method'), h('select', { name: 'paymentMethod' }, [...Object.entries(PM_LABEL), ['postpaid', 'Pay after the service (post-paid)']].map(([v, l]) => h('option', { value: v, selected: v === 'cash' }, l))),
    h('label', { class: 'terms' }, h('input', { name: 'markPaid', type: 'checkbox' }), h('span', {}, 'Already paid – confirm now and issue the invoice (otherwise the client gets a card payment link)')), h('p', {}, h('button', { class: 'btn' }, 'Create booking')));
  modal(h('h2', {}, 'New booking'), f);
}
