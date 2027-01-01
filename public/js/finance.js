import { api, h, clear, toast, money, dateKey } from '/js/common.js';

const A = (m, p, b) => api(m, `/api/admin${p}`, b);
const F = { view: 'overview', from: null, to: null };
const MV = { capital: 'Owner capital introduced', drawing: 'Owner drawings', vat_payment: 'VAT paid to FTA' };
const monthName = (k) => new Date(`${k}-01T12:00:00Z`).toLocaleString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });

function presets(today) {
  const d = new Date(today + 4 * 3600000), y = d.getUTCFullYear(), m = d.getUTCMonth();
  const key = (yy, mm, dd) => new Date(Date.UTC(yy, mm, dd)).toISOString().slice(0, 10);
  return [
    ['This month', key(y, m, 1), key(y, m + 1, 0)], ['Last month', key(y, m - 1, 1), key(y, m, 0)],
    ['This year', key(y, 0, 1), key(y, 11, 31)], ['All time', '2020-01-01', key(y, 11, 31)],
  ];
}

export async function financeView(el, cfg) {
  const vatOn = cfg.vatRate > 0;
  const P = presets(cfg.today);
  if (!F.from) [, F.from, F.to] = P[2];
  const draw = async () => {
    const body = h('div', {}, 'Loading…');
    const qsr = `from=${F.from}&to=${F.to}`;
    const subs = [['overview', 'Overview'], ['pl', 'Profit & Loss'], ['cf', 'Cash flow'], ['bs', 'Balance sheet'], ['entries', 'Expenses & entries']];
    const from = h('input', { type: 'date', value: F.from }), to = h('input', { type: 'date', value: F.to });
    const apply = () => { if (from.value && to.value && from.value <= to.value) { F.from = from.value; F.to = to.value; draw(); } else toast('Please choose a valid period.'); };
    clear(el).append(
      h('div', { class: 'tabs sub' }, subs.map(([k, l]) => h('button', { class: F.view === k ? 'on' : '', onclick: () => { F.view = k; draw(); } }, l))),
      h('div', { class: 'card noprint' }, h('div', { class: 'row' }, h('div', {}, h('label', {}, 'From'), from), h('div', {}, h('label', {}, 'To (balance sheet as at this date)'), to),
        h('div', {}, h('label', {}, '\u00a0'), h('button', { class: 'btn sm', onclick: apply }, 'Show'))),
        h('p', { class: 'small' }, P.map(([l, a, b]) => h('button', { class: 'btn alt sm gap', onclick: () => { F.from = a; F.to = b; draw(); } }, l)), ' ',
          h('button', { class: 'btn alt sm', onclick: () => print() }, 'Print / PDF'), ' ', h('a', { class: 'btn alt sm', href: `/api/admin/reports.xlsx?${qsr}`, download: '' }, 'Export to Excel'))),
      body);
    try {
      if (F.view === 'entries') return await entries(body, qsr, draw, vatOn);
      const r = await A('GET', `/reports?${qsr}`);
      const title = h('h2', {}, { overview: 'Overview', pl: 'Profit & Loss statement', cf: 'Cash flow statement', bs: 'Balance sheet' }[F.view]);
      const sub = h('p', { class: 'muted small' }, F.view === 'bs' ? `As at ${F.to}` : `${F.from} to ${F.to}`, ' · cash basis · amounts in AED' + (vatOn ? ', VAT shown separately' : ', VAT is not applicable'));
      clear(body).append(title, sub, { overview, pl: plView, cf: cfView, bs: bsView }[F.view](r, vatOn));
    } catch (e) { clear(body).append(h('div', { class: 'alert bad' }, e.message)); }
  };
  draw();
}

const tbl = (rows) => h('div', { class: 'tablewrap' }, h('table', { class: 'fin' }, h('tbody', {}, rows.map(([label, amt, cls]) =>
  h('tr', { class: cls || '' }, h('td', {}, label), h('td', { class: 'num' }, amt === null ? '' : money(amt || 0)))))));

function overview(r, vatOn) {
  const { pl, cf, bs } = r, max = Math.max(1, ...r.series.flatMap((s) => [s.revenue, s.expenses]));
  const bar = (v, c) => { const i = h('i', { class: c, title: money(v) }); i.style.height = `${Math.max(1, Math.round((Math.max(0, v) / max) * 100))}%`; return i; }; // CSSOM is allowed by the CSP, style attributes are not
  return h('div', {},
    h('div', { class: 'kpis' },
      h('div', { class: 'kpi' }, h('b', { class: 'fin-n' }, money(pl.netRevenue)), `Net revenue (${pl.sales} sales)`),
      h('div', { class: 'kpi' }, h('b', { class: 'fin-n' }, money(pl.totalExpenses)), 'Expenses'),
      h('div', { class: `kpi ${pl.netProfit < 0 ? 'neg' : 'pos'}` }, h('b', { class: 'fin-n' }, money(pl.netProfit)), `Net profit${pl.netRevenue ? ` (${Math.round((pl.netProfit / pl.netRevenue) * 100)}% margin)` : ''}`),
      h('div', { class: 'kpi' }, h('b', { class: 'fin-n' }, money(cf.closing)), 'Cash & bank at period end'),
      vatOn ? h('div', { class: 'kpi' }, h('b', { class: 'fin-n' }, money(bs.vatPayable - bs.vatReceivable)), bs.vatReceivable ? 'VAT recoverable (negative)' : 'VAT owed to FTA') : ''),
    h('div', { class: 'card' }, h('h3', {}, 'Last 12 months'),
      h('div', { class: 'chart' }, r.series.map((s) => h('div', { class: 'col' }, h('div', { class: 'bars' }, bar(s.revenue, 'rev'), bar(s.expenses, 'exp')), h('small', {}, monthName(s.month)), h('small', { class: s.profit < 0 ? 'negt' : 'post' }, Math.round(s.profit).toLocaleString('en-US'))))),
      h('p', { class: 'small muted' }, h('span', { class: 'dot rev' }), ' Net revenue  ', h('span', { class: 'dot exp' }), ' Expenses  · number under each month = profit')),
    h('p', { class: 'small muted' }, 'Tip: record rent, salaries, subscriptions and gateway fees under "Expenses & entries", otherwise profit is overstated.'));
}

const plView = ({ pl }) => tbl([
  ['Revenue', null, 'head'], ['Online sessions', pl.online], ['Office sessions', pl.offline], ['Less: credit notes (refunds)', -pl.creditNotes], ['Net revenue', pl.netRevenue, 'total'],
  ['Expenses', null, 'head'], ...(pl.expenses.length ? pl.expenses.map((e) => [e.category, e.amount]) : [['No expenses recorded in this period', null]]), ['Total expenses', pl.totalExpenses, 'total'],
  ['Net profit / (loss)', pl.netProfit, 'total grand'],
]);

const cfView = ({ cf }) => tbl([
  ['Opening cash & bank', cf.opening, 'total'],
  ['Operating activities', null, 'head'], ['Received from clients - card / bank transfer', cf.receipts.bank], ['Received from clients - cash', cf.receipts.cash], ['Refunds paid', cf.refunds],
  ['Expenses paid', cf.expensesPaid], ...(cf.vatPaid ? [['VAT paid to FTA', cf.vatPaid]] : []), ['Net cash from operations', cf.operating, 'total'],
  ['Financing (owner)', null, 'head'], ['Capital introduced', cf.capital], ['Drawings', cf.drawings], ['Net cash from financing', cf.financing, 'total'],
  ['Net change in cash', cf.net, 'total'], ['Closing cash & bank', cf.closing, 'total grand'],
]);

const bsView = ({ bs }) => h('div', {}, tbl([
  ['Assets', null, 'head'], ['Cash on hand', bs.cash], ['Bank (incl. card receipts)', bs.bank], ...(bs.vatReceivable ? [['VAT recoverable', bs.vatReceivable]] : []), ['Total assets', bs.assets, 'total'],
  ['Liabilities', null, 'head'], ...(bs.vatPayable ? [['VAT payable to FTA', bs.vatPayable]] : [['No liabilities', null]]), ['Total liabilities', bs.liabilities, 'total'],
  ['Owner\'s equity', null, 'head'], ['Capital introduced', bs.capital], ['Less: drawings', -bs.drawings], ['Retained earnings (all profit to date)', bs.retained], ['Total equity', bs.equity, 'total'],
  ['Total liabilities + equity', bs.liabilities + bs.equity, 'total grand'],
]), h('p', { class: bs.check === 0 ? 'small muted' : 'alert bad' }, bs.check === 0 ? 'Balanced: assets = liabilities + equity.' : `Out of balance by ${money(bs.check)}. Please check the entries.`));

async function entries(body, qsr, redraw, vatOn) {
  const r = await A('GET', `/finance/entries?${qsr}`);
  const t0 = dateKey(Date.now());
  const sel = (name, opts) => h('select', { name }, opts.map(([v, l]) => h('option', { value: v }, l)));
  const send = (path, form) => async (e) => {
    e.preventDefault();
    try { await A('POST', path, Object.fromEntries(new FormData(form))); toast('Saved'); redraw(); } catch (x) { toast(x.message, 5000); }
  };
  const f1 = h('form', {}, h('div', { class: 'row' },
    h('div', {}, h('label', {}, 'Date'), h('input', { name: 'date', type: 'date', value: t0, required: true })),
    h('div', {}, h('label', {}, 'Category'), sel('category', r.categories.map((c) => [c, c]))),
    h('div', {}, h('label', {}, 'Supplier'), h('input', { name: 'supplier', maxlength: 100 }))),
    h('div', { class: 'row' },
      h('div', {}, h('label', {}, vatOn ? 'Amount before VAT' : 'Amount'), h('input', { name: 'net', type: 'number', step: '0.01', min: '0.01', required: true })),
      vatOn ? h('div', {}, h('label', {}, 'VAT (5%, if on invoice)'), h('input', { name: 'vat', type: 'number', step: '0.01', min: '0', value: '0' })) : '',
      h('div', {}, h('label', {}, 'Paid from'), sel('method', [['bank', 'Bank'], ['cash', 'Cash']])),
      h('div', {}, h('label', {}, 'Note'), h('input', { name: 'note', maxlength: 300 }))),
    h('p', {}, h('button', { class: 'btn' }, 'Add expense')));
  f1.onsubmit = send('/expenses', f1);
  const f2 = h('form', {}, h('div', { class: 'row' },
    h('div', {}, h('label', {}, 'Date'), h('input', { name: 'date', type: 'date', value: t0, required: true })),
    h('div', {}, h('label', {}, 'Type'), sel('kind', Object.entries(MV).filter(([k]) => vatOn || k !== 'vat_payment'))),
    h('div', {}, h('label', {}, 'Amount'), h('input', { name: 'amount', type: 'number', step: '0.01', min: '0.01', required: true })),
    h('div', {}, h('label', {}, 'Bank or cash'), sel('method', [['bank', 'Bank'], ['cash', 'Cash']])),
    h('div', {}, h('label', {}, 'Note'), h('input', { name: 'note', maxlength: 300 }))),
    h('p', {}, h('button', { class: 'btn' }, 'Add entry')));
  f2.onsubmit = send('/equity', f2);
  const del = (path, id) => h('button', { class: 'btn alt sm', onclick: async () => { if (!confirm('Delete this entry?')) return; try { await A('DELETE', `${path}/${id}`); redraw(); } catch (x) { toast(x.message); } } }, 'Delete');
  const day = (ts) => dateKey(ts);
  clear(body).append(
    h('div', { class: 'card' }, h('h3', {}, 'Add an expense'), h('p', { class: 'small muted' }, vatOn ? 'Every cost of running the business. VAT on the supplier invoice is kept separate (it reduces the VAT you owe).' : 'Every cost of running the business. Enter the full amount paid. VAT is not applicable.'), f1),
    h('div', { class: 'card' }, h('h3', {}, 'Owner capital, drawings and VAT payments'),
      h('p', { class: 'small muted' }, 'Enter your opening cash/bank balance as "Owner capital introduced" dated on the day you start using these reports. These entries are not income or expense.'), f2),
    h('h3', {}, `Expenses (${F.from} to ${F.to})`),
    h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', 'Category', 'Supplier', 'Amount', ...(vatOn ? ['VAT'] : []), 'Paid from', 'Note', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, r.expenses.map((e) => h('tr', {}, h('td', {}, day(e.date_ts)), h('td', {}, e.category), h('td', {}, e.supplier), h('td', {}, money(e.net)), ...(vatOn ? [h('td', {}, money(e.vat))] : []), h('td', {}, e.method), h('td', {}, e.note), h('td', {}, del('/expenses', e.id))))))),
    !r.expenses.length ? h('p', { class: 'muted' }, 'No expenses in this period.') : '',
    h('h3', {}, 'Owner & VAT entries'),
    h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', 'Type', 'Amount', 'Bank / cash', 'Note', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, r.moves.map((m) => h('tr', {}, h('td', {}, day(m.date_ts)), h('td', {}, MV[m.kind]), h('td', {}, money(m.amount)), h('td', {}, m.method), h('td', {}, m.note), h('td', {}, del('/equity', m.id))))))),
    !r.moves.length ? h('p', { class: 'muted' }, 'No entries in this period.') : '');
}
