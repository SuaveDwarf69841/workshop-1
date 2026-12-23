// Receipts and invoices: reading the items, prices and totals out of their text.
// Pictures and PDFs are turned into text first, and then go through the same reading as pasted text.

/* a made-up receipt with each amount written the way `m` writes it: 1520.00 + 48.50 = 1568.50, + 25.00 postage = 1593.50 */
const receipt = (m, date = '12/11/2026') => ['Made Up Supplies', 'Tax Invoice INV-2041', date, `Rolling mill ${m('1520.00')}`, `Ring mandrel ${m('48.50')}`, `Subtotal ${m('1568.50')}`, `Shipping ${m('25.00')}`, `Total ${m('1593.50')}`].join('\n');
const comma = v => v.replace(/^1(?=\d{3}\.)/, '1,');
const right = { items: [['Rolling mill', 1, 1520], ['Ring mandrel', 1, 48.5]], sub: 1568.5, ship: 25, total: 1593.5, date: '2026-11-12' };
const read = (d, text) => d.app(x => { const p = parseInvoice(x); return { items: p.items.map(i => [i.desc, i.qty, i.each]), sub: p.sub, ship: p.ship, total: p.total, date: p.date }; }, text);

module.exports = {
  'A receipt for $1520.00, with no comma, is saved as $1,520 and not $152': async t => {
    const d = await t.phone();
    await d.app(() => orderEdit(null));
    await d.tap('#oPaste');
    await d.page.locator('#oPasteT').fill(receipt(v => '$' + v));
    await d.tap('#oPasteGo');
    t.same('the prices', await d.app(() => $$('#oRows [data-f=each]').map(x => x.value)), ['1520.00', '48.50']);
    t.same('the postage and total', await d.app(() => ['ship', 'total'].map(n => $(`#dform [name=${n}]`).value)), ['25.00', '1593.50']);
    await d.tap('#dFoot .pri');
    await d.closed('the order');
    t.same('the total in Money', await d.app(() => S.ledger.reduce((a, x) => a + Math.round(x.amount * 100), 0) / 100), 1593.5);
    t.same('the questions asked', d.asked, []); // it asks before saving when the items and total don't match
  },

  'Receipts read the same however their prices are written': async t => {
    const d = await t.phone();
    const ways = { '$1,520.00': v => '$' + comma(v), '$1520.00': v => '$' + v, '$ 1520.00': v => '$ ' + v, 'AUD 1520.00': v => 'AUD ' + v, '1,520.00': comma, '1520.00': v => v };
    for (const [way, m] of Object.entries(ways)) t.same('a receipt with prices like ' + way, await read(d, receipt(m)), right);
    const total = async s => (await read(d, `Made Up Supplies\nKiln ${s}\nTotal ${s}`)).total;
    t.same('$1520 with no cents', await total('$1520'), 1520);
    t.same('A$1520.00', await total('A$1520.00'), 1520);
    t.same('$12500.00', await total('$12500.00'), 12500);
    t.same('$1250000.00', await total('$1250000.00'), 1250000);
    t.same('two at 1520.00', (await read(d, 'Made Up Supplies\nRolling mill 2 1520.00 3040.00\nTotal 3040.00')).items, [['Rolling mill', 2, 1520]]);
  },

  'A date written with dots isn’t read as an item': async t => {
    const d = await t.phone();
    for (const m of [v => '$' + v, v => v]) t.same('the receipt', await read(d, receipt(m, 'Date: 12.11.2026')), right);
  },
};
