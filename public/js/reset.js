import { api, h, clear, toast, money, fmtStamp } from '/js/common.js';

/** Settings card: delete demo bookings and everything attached to them, keeping the ticked (live-payment) ones. */
export function resetCard() {
  const box = h('div', { class: 'card' }, h('h2', {}, 'Reset test data'), h('p', { class: 'muted small' }, 'Removes demo bookings, invoices, messages and history. Your settings, prices, expenses and entries stay.'));
  const open = h('button', { class: 'btn alt', onclick: load }, 'Review and reset…');
  box.append(open);
  async function load() {
    const { bookings } = await api('GET', '/api/admin/reset/preview');
    const ticks = new Map(bookings.map((b) => [b.id, h('input', { type: 'checkbox', checked: b.live })]));
    const word = h('input', { placeholder: 'Type RESET', autocomplete: 'off' });
    clear(box).append(h('h2', {}, 'Reset test data'),
      h('p', {}, 'Tick the bookings to ', h('b', {}, 'keep'), '. Everything not ticked is deleted for good. A backup copy of the database is saved on the server first. Ticked by default: paid through the live card gateway.'),
      h('div', { class: 'tablewrap' }, h('table', {}, h('thead', {}, h('tr', {}, ['Keep', 'Reference', 'Customer', 'Status', 'Total', 'Payment', 'Paid'].map((x) => h('th', {}, x)))),
        h('tbody', {}, bookings.map((b) => h('tr', {}, h('td', {}, ticks.get(b.id)), h('td', {}, b.reference), h('td', {}, b.customer_name), h('td', {}, `${b.status}/${b.payment_status}`), h('td', {}, money(b.total)),
          h('td', {}, b.live ? 'Live gateway' : (b.payment_ref || '-').slice(0, 14)), h('td', {}, b.paid_at ? fmtStamp(b.paid_at) : '-')))))),
      h('div', { class: 'row' }, word, h('button', { class: 'btn danger', onclick: async () => {
        const keep = [...ticks].filter(([, c]) => c.checked).map(([id]) => id);
        if (!confirm(`Keep ${keep.length} booking(s) and permanently delete ${bookings.length - keep.length}?`)) return;
        try { const r = await api('POST', '/api/admin/reset', { confirm: word.value, keep }); toast(`Done: kept ${r.kept}, deleted ${r.bookings}.`, 7000); load(); } catch (e) { toast(e.message, 6000); }
      } }, 'Delete everything not ticked')));
  }
  return box;
}
