// Consignment: what's at each shop, and what a shop's report does to it. The figures were worked out by hand.
const SHOP = { id: 'sh', name: 'Test Gallery', shop: true, comm: 40 };
const OTHER = { id: 'ot', name: 'Other Gallery', shop: true, comm: 50 };
const PIECES = [['opal', 'Opal pendant', 'T-01', 1, 320], ['ring', 'Stacking ring', 'T-02', 5, 90], ['cuff', 'Hammered cuff', 'T-03', 2, 150]];
const add = (d, c, r) => d.app(([c, r]) => put(c, r), [c, r]);

/* a phone with three kinds of piece at Test Gallery: the opal pendant, 4 of the 5 stacking rings and both cuffs */
async function phone(t) {
  const d = await t.phone();
  await add(d, 'customers', SHOP);
  await add(d, 'customers', OTHER);
  for (const [id, name, sku, qty, price] of PIECES) await add(d, 'stock', { id, cat: 'jewel', kind: 'Ring', name, sku, qty, unit: 'pcs', cost: 40, price, comps: [], date: '2026-10-01', log: [{ d: '2026-10-01', q: qty, w: 'Added' }] });
  for (const [item, qty, price] of [['opal', 1, 320], ['ring', 4, 90], ['cuff', 2, 150]]) await add(d, 'consign', { id: 'c-' + item, shop: 'sh', item, name: PIECES.find(p => p[0] === item)[1], sku: '', qty, price, comm: 40, sent: '2026-11-01', status: 'out' });
  return d;
}
/* [how many you own, at the shop, sold by the shop, back from the shop] */
const count = (d, id) => d.app(id => { const at = st => S.consign.filter(k => k.item === id && k.shop === 'sh' && k.status === st).reduce((a, k) => a + k.qty, 0); return [byId('stock', id).qty, at('out'), at('sold'), at('back')]; }, id);
const counts = async d => ({ opal: await count(d, 'opal'), ring: await count(d, 'ring'), cuff: await count(d, 'cuff') });
const sales = d => d.app(() => S.sales.map(s => { const c = saleCalc(s); return { total: c.total, commission: s.fees, paid: s.paid, date: s.date, lines: s.lines.map(l => [l.item, l.qty, l.price]) }; }));
const toAsk = d => d.app(() => Object.fromEntries(conOut().filter(k => conAskQ(k)).map(k => [k.item, conAskQ(k)])));
/* adds a report the way a person does: Add a report, Paste it, then Check it */
async function report(d, text) {
  await d.app(() => conAdd(byId('customers', 'sh')));
  await d.tap('#krP');
  await d.page.fill('#krT', text);
  await d.tap('#krGo');
  await d.until('the report is checked', () => !!document.querySelector('#ssGo') || !!document.querySelector('dialog.ask'));
}
async function save(d) {
  await d.tap('#ssGo');
  await d.until('the report is saved', () => !document.querySelector('#ssGo'));
}
const START = { opal: [1, 1, 0, 0], ring: [5, 4, 0, 0], cuff: [2, 2, 0, 0] };
const SOLD = 'Sales report\nItem,Code,Qty,Price,Date\nOpal pendant,T-01,1,320,03/11/2026\nStacking ring,T-02,1,90,03/11/2026\nStacking ring,T-02,1,80,20/11/2026\n';

module.exports = {
  'A shop’s report changes nothing until it’s saved, then takes every sale off what’s at the shop': async t => {
    const d = await phone(t);
    await report(d, SOLD);
    t.same('stock while looking over the report', await counts(d), START);
    t.same('sales while looking over the report', await sales(d), []);
    await save(d);
    await d.reopen();
    // the ring is on two lines of the report, so both have to count
    t.same('stock after saving', await counts(d), { opal: [0, 0, 1, 0], ring: [3, 2, 2, 0], cuff: [2, 2, 0, 0] });
    // 320 + 90 + 80 = 490, and the shop keeps 40%
    t.same('the sale', await sales(d), [{ total: 490, commission: 196, paid: true, date: '2026-11-20', lines: [['opal', 1, 320], ['ring', 1, 90], ['ring', 1, 80]] }]);
    t.same('a report that only lists sales leaves nothing to ask about', await toAsk(d), {});
  },

  'Adding the same report twice doesn’t sell anything twice, and a longer one adds only what’s new': async t => {
    const d = await phone(t);
    await report(d, SOLD);
    await save(d);
    const after = await counts(d);
    await report(d, SOLD);
    await d.tap('dialog.ask [data-a="1"]'); // go on anyway
    await d.until('the report is checked', () => !!document.querySelector('#ssGo'));
    await save(d);
    t.same('stock after the same report again', await counts(d), after);
    t.same('sales after the same report again', (await sales(d)).length, 1);
    await report(d, SOLD + 'Hammered cuff,T-03,1,150,28/11/2026\n');
    await save(d);
    t.same('stock after a longer report', await counts(d), { ...after, cuff: [1, 1, 1, 0] });
    t.same('the new sale', (await sales(d))[1].lines, [['cuff', 1, 150]]);
  },

  'Pieces missing from a shop’s stock list are kept to ask about, not marked as sold': async t => {
    const d = await phone(t);
    await report(d, 'Current stock\nStacking ring 3\nHammered cuff 2');
    await save(d);
    await d.reopen();
    t.same('stock', await counts(d), START);
    t.same('sales', await sales(d), []);
    t.same('to ask about', await toAsk(d), { opal: 1, ring: 1 });
    await d.app(() => conShop(byId('customers', 'sh')));
    await d.tap('[data-ok=ring]');
    await d.until('the ring is marked as still there', () => !conOut().some(k => k.item === 'ring' && conAskQ(k)));
    t.same('to ask about, once the ring is found', await toAsk(d), { opal: 1 });
  },

  'Without a report, some of a piece can be sold, some sent back and the rest left there': async t => {
    const d = await phone(t);
    await d.app(() => conSettle(byId('customers', 'sh')));
    const row = id => `#dBody [data-g=${id}] `;
    await d.tap(row('ring') + '[data-st=sold][data-d="1"]');
    await d.tap(row('ring') + '[data-st=sold][data-d="1"]');
    await d.tap(row('ring') + '[data-st=back][data-d="1"]');
    await d.tap(row('opal') + '[data-v=back]');
    await save(d);
    await d.reopen();
    // pieces that come back are still yours, so only the two sold leave your stock
    t.same('stock', await counts(d), { opal: [1, 0, 0, 1], ring: [3, 1, 2, 1], cuff: [2, 2, 0, 0] });
    t.same('sales', (await sales(d)).map(s => [s.total, s.commission]), [[180, 72]]);
  },

  'A piece the shop isn’t meant to have is left out unless it’s chosen': async t => {
    const d = await phone(t);
    await add(d, 'stock', { id: 'bro', cat: 'jewel', kind: 'Brooch', name: 'Leaf brooch', sku: 'T-09', qty: 1, unit: 'pcs', cost: 40, price: 210, comps: [], date: '2026-10-01', log: [{ d: '2026-10-01', q: 1, w: 'Added' }] });
    await add(d, 'consign', { id: 'c-bro', shop: 'ot', item: 'bro', name: 'Leaf brooch', sku: 'T-09', qty: 1, price: 210, comm: 50, sent: '2026-11-01', status: 'out' });
    const other = () => d.app(() => [byId('stock', 'bro').qty, S.consign.filter(k => k.item === 'bro' && k.shop === 'ot' && k.status === 'out').reduce((a, k) => a + k.qty, 0)]);
    const text = 'Sold:\nOpal pendant $320\nLeaf brooch $210';
    await report(d, text);
    await save(d);
    t.same('the brooch, still at the other shop', await other(), [1, 1]);
    t.same('the sale', (await sales(d)).map(s => s.lines), [[['opal', 1, 320]]]);
    await report(d, 'Sold:\nLeaf brooch $210');
    await d.tap('[data-x="0"] [data-in="1"]');
    await save(d);
    t.same('the brooch once chosen, gone from the other shop too', await other(), [0, 0]);
    t.same('its sale, with this shop’s 40%', (await sales(d)).slice(1).map(s => [s.total, s.commission]), [[210, 84]]);
  },

  'Deleting a shop’s sale puts the pieces back at the shop, and Undo takes off only what was sold': async t => {
    const d = await phone(t);
    await report(d, SOLD);
    await save(d);
    const after = await counts(d);
    await d.app(() => saleEdit(S.sales[0]));
    await d.tap('#dDel');
    await d.until('the sale is deleted', () => !S.sales.length && !dlg.open);
    t.same('stock once deleted', await counts(d), START);
    await d.tap('#toast button');
    await d.until('the sale is back', () => S.sales.length === 1);
    await d.reopen();
    t.same('stock after Undo', await counts(d), after);
  },
};
