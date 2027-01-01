import { DUBAI_OFFSET_MS } from './time.js';

export const EXPENSE_CATEGORIES = ['Rent', 'Salaries & wages', 'Marketing & advertising', 'Software & subscriptions', 'Payment gateway fees', 'Professional fees', 'Utilities & internet', 'Licences & government fees', 'Office & supplies', 'Travel & transport', 'Other'];
export const MOVE_KINDS = ['capital', 'drawing', 'vat_payment'];

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const monthOf = (ts) => new Date(ts + DUBAI_OFFSET_MS).toISOString().slice(0, 7);
// card and bank transfer land in the bank; cash stays in the cash box
const acct = (method) => (method === 'cash' ? 'cash' : 'bank');

/**
 * Everything the statements need, read from invoices (sales and credit notes), expenses and owner/VAT entries.
 * Basis: cash. An invoice is issued the moment a booking is paid, so sales and receipts fall on the same day.
 * Card payments are treated as banked on the payment day (the gateway settles a few days later).
 */
function load(db) {
  const sales = [], cash = [], expenses = [];
  const add = (ts, a, type, amount) => cash.push({ ts, acct: a, type, amount });
  for (const i of db.prepare('SELECT i.issued_at, i.net, i.vat, i.total, i.credit_note_at, i.status, b.payment_method m, b.service_kind kind FROM invoices i JOIN bookings b ON b.id=i.booking_id').all()) {
    sales.push({ ts: i.issued_at, kind: i.kind, net: i.net, vat: i.vat, credit: false });
    add(i.issued_at, acct(i.m), 'receipts', i.total);
    if (i.credit_note_at) {
      sales.push({ ts: i.credit_note_at, kind: i.kind, net: -i.net, vat: -i.vat, credit: true });
      add(i.credit_note_at, acct(i.m), 'refunds', -i.total);
    }
  }
  const registered = Number(db.prepare("SELECT value FROM settings WHERE key='vat_rate'").get()?.value) > 0;
  for (const e of db.prepare('SELECT * FROM expenses').all()) {
    // not VAT-registered: VAT paid to suppliers cannot be recovered, so it is part of the cost
    expenses.push(registered ? e : { ...e, net: e.net + e.vat, vat: 0 });
    add(e.date_ts, e.method, 'expenses', -(e.net + e.vat));
  }
  const moves = db.prepare('SELECT * FROM equity_moves').all();
  for (const m of moves) add(m.date_ts, m.method, m.kind === 'capital' ? 'capital' : m.kind === 'drawing' ? 'drawings' : 'vat_paid', m.kind === 'capital' ? m.amount : -m.amount);
  return { sales, cash, expenses, moves };
}

const sum = (rows, f) => rows.reduce((s, r) => s + f(r), 0);

function profit(d, from, to) {
  const inR = (r) => r.ts >= from && r.ts < to;
  const sales = d.sales.filter(inR);
  const gross = (k) => r2(sum(sales.filter((s) => !s.credit && s.kind === k), (s) => s.net));
  const creditNotes = r2(-sum(sales.filter((s) => s.credit), (s) => s.net));
  const exp = d.expenses.filter((e) => e.date_ts >= from && e.date_ts < to);
  const byCat = EXPENSE_CATEGORIES.map((c) => ({ category: c, amount: r2(sum(exp.filter((e) => e.category === c), (e) => e.net)) })).filter((c) => c.amount);
  const revenue = r2(gross('online') + gross('offline'));
  const netRevenue = r2(revenue - creditNotes);
  const totalExpenses = r2(sum(byCat, (c) => c.amount));
  return { online: gross('online'), offline: gross('offline'), revenue, creditNotes, netRevenue, expenses: byCat, totalExpenses, netProfit: r2(netRevenue - totalExpenses), sales: sales.filter((s) => !s.credit).length };
}

export function buildReports(db, from, to) {
  const d = load(db);
  const flow = (type, a, b, acc) => r2(sum(d.cash.filter((c) => c.type === type && c.ts >= a && c.ts < b && (!acc || c.acct === acc)), (c) => c.amount));
  const balance = (acc, before) => r2(sum(d.cash.filter((c) => c.ts < before && (!acc || c.acct === acc)), (c) => c.amount));

  const pl = profit(d, from, to);

  const receipts = flow('receipts', from, to), refunds = flow('refunds', from, to), expensesPaid = flow('expenses', from, to), vatPaid = flow('vat_paid', from, to);
  const capital = flow('capital', from, to), drawings = flow('drawings', from, to);
  const operating = r2(receipts + refunds + expensesPaid + vatPaid), financing = r2(capital + drawings);
  const opening = balance(null, from), closing = balance(null, to);
  const cf = {
    receipts: { cash: flow('receipts', from, to, 'cash'), bank: flow('receipts', from, to, 'bank'), total: receipts },
    refunds, expensesPaid, vatPaid, operating, capital, drawings, financing,
    net: r2(operating + financing), opening, closing,
  };

  const upto = (r) => r.ts < to;
  const vatOut = sum(d.sales.filter(upto), (s) => s.vat);
  const vatIn = sum(d.expenses.filter((e) => e.date_ts < to), (e) => e.vat);
  const vatBalance = r2(vatOut - vatIn + flow('vat_paid', 0, to)); // vat_paid is negative cash, so adding it reduces what is owed
  const capitalIn = flow('capital', 0, to), drawn = -flow('drawings', 0, to);
  const retained = r2(sum(d.sales.filter(upto), (s) => s.net) - sum(d.expenses.filter((e) => e.date_ts < to), (e) => e.net));
  const cashBox = balance('cash', to), bank = balance('bank', to);
  const assets = r2(cashBox + bank + Math.max(0, -vatBalance));
  const liabilities = r2(Math.max(0, vatBalance));
  const equity = r2(capitalIn - drawn + retained);
  const bs = { cash: cashBox, bank, vatReceivable: r2(Math.max(0, -vatBalance)), assets, vatPayable: liabilities, liabilities, capital: capitalIn, drawings: drawn, retained, equity, check: r2(assets - liabilities - equity) };

  // last 12 months ending with the month of `to`
  const end = new Date(to - 1 + DUBAI_OFFSET_MS), series = [];
  for (let k = 11; k >= 0; k--) {
    const m0 = Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - k, 1) - DUBAI_OFFSET_MS;
    const m1 = Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - k + 1, 1) - DUBAI_OFFSET_MS;
    const p = profit(d, m0, m1);
    series.push({ month: monthOf(m0), revenue: p.netRevenue, expenses: p.totalExpenses, profit: p.netProfit });
  }
  return { pl, cf, bs, series };
}
