// Receipts and invoices: reading the items, prices and totals out of their text.
// Pictures and PDFs are turned into text first, and then go through the same reading as pasted text.

/* a made-up receipt with each amount written the way `m` writes it: 1520.00 + 48.50 = 1568.50, + 25.00 postage = 1593.50 */
const receipt = (m, date = '12/11/2026') => ['Made Up Supplies', 'Tax Invoice INV-2041', date, `Rolling mill ${m('1520.00')}`, `Ring mandrel ${m('48.50')}`, `Subtotal ${m('1568.50')}`, `Shipping ${m('25.00')}`, `Total ${m('1593.50')}`].join('\n');
const comma = v => v.replace(/^1(?=\d{3}\.)/, '1,');
const right = { items: [['Rolling mill', 1, 1520], ['Ring mandrel', 1, 48.5]], sub: 1568.5, ship: 25, total: 1593.5, date: '2026-11-12' };
const read = (d, text) => d.app(x => { const p = parseInvoice(x); return { items: p.items.map(i => [i.desc, i.qty, i.each]), sub: p.sub, ship: p.ship, total: p.total, date: p.date }; }, text);

/* a made-up Alibaba tax invoice, as the app gets its text from the PDF: a long name wraps around its figures, which are level with its middle.
   Prices are before 10% tax. 2 × 5.00, 4 × 2.50 and 1,000 × 0.0112 come to 11.00, 11.00 and 12.32 with tax, and the postage to 2.20 + 1.10.
   US$: 34.32 + 3.30 = 37.62. A$: 17.00 + 17.00 + 19.04 + 3.40 + 1.70 = 58.14 */
const pearl = f => `Made up loose\nround pearls\n${f}\nwhite 6mm\nno hole`;
const alibaba = `Tax Invoice
Shipping Address :
Sam Sample
1 Test Street
Australia
Invoice No. : AU000000000000000001
Invoice Date : 2026-11-05
Marketplace Operator:
Sold By:   Test Seller   Alibaba.com Singapore E-Commerce Private Limited
1111 2222 3333
Unit Price   Amount (Transaction
ITEMS   Qty   Discount   Tax Rate   Tax Amount   Amount (In AUD)
(tax excl.)   Currency: USD)
Order Number: 100000000000000001
${pearl('2.00   5.000000   10%   0.50000000   11.00   17.00')}
${pearl('4.00   2.500000   10%   0.25000000   11.00   17.00')}
Test jump rings   1,000.00   0.011200   10%   0.00112000   12.32   19.04
Shipping Fee   -   2.00   -   10%   0.20   2.20   3.40
Shipping Fee   -   1.00   -   10%   0.10   1.10   1.70
Grand Total   37.62   58.14
Credit   0.0000   0.00
Amount paid   37.6200   58.14
GST%   Taxable base   Total GST
10%   52.85   5.29
Total   52.85   5.29`;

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

  'An Alibaba invoice fills in every item, the postage and both totals, and claims no GST': async t => {
    const d = await t.phone();
    await d.app(() => orderEdit(null));
    await d.tap('#oPaste');
    await d.page.locator('#oPasteT').fill(alibaba);
    await d.tap('#oPasteGo');
    const box = n => d.app(n => $(`#dform [name=${n}]`).value, n), name = 'Made up loose round pearls white 6mm no hole';
    t.same('the items', await d.app(() => $$('#oRows .oitem').map(x => ['desc', 'qty', 'each', 'cat'].map(k => x.querySelector(`[data-f=${k}]`).value))),
      [[name, '2', '5.50', 'Cut stones'], [name, '4', '2.75', 'Cut stones'], ['Test jump rings', '1000', '0.01232', 'Findings & chain']]);
    t.same('the rest of the form', [await box('supplier'), await box('date'), await box('ref'), await box('cur'), await box('ship'), await box('disc'), await box('total'), await box('aud')],
      ['Alibaba', '2026-11-05', 'AU000000000000000001', 'USD', '3.30', '', '37.62', '58.14']);
    await d.tap('#dFoot .pri');
    await d.closed('the order');
    t.same('the total in Money, in Australian dollars', await d.app(() => S.ledger.reduce((a, x) => a + Math.round(x.amount * 100), 0) / 100), 58.14);
    t.same('GST claimed', await d.app(() => S.ledger.map(x => x.gst)), [false, false, false]);
    t.same('what went into stock', await d.app(() => S.stock.map(x => [x.kind, x.qty]).sort((a, b) => a[1] - b[1])), [['Pearl', 2], ['Pearl', 4], ['Findings', 1000]]);
    t.same('the questions asked', d.asked, []);
  },

  'An Alibaba invoice still reads when its text is copied out with the names first': async t => {
    const d = await t.phone();
    const one = f => `Made up loose\nround pearls\nwhite 6mm\nno hole\n${f}`, name = 'Made up loose round pearls white 6mm no hole';
    const a = alibaba.replace(pearl('2.00   5.000000   10%   0.50000000   11.00   17.00'), one('2.00 5.000000 10% 0.50000000 11.00 17.00')).replace(pearl('4.00   2.500000   10%   0.25000000   11.00   17.00'), one('4.00 2.500000 10% 0.25000000 11.00 17.00')).replace(/ {3}/g, ' ');
    const got = await read(d, a);
    t.same('the items', got.items, [[name, 2, 5.5], [name, 4, 2.75], ['Test jump rings', 1000, 0.01232]]);
    t.same('the postage and total', [got.ship, got.total], [3.3, 37.62]);
  },

  'A picture of an Alibaba invoice reads too, even with its last columns and some postage missing': async t => {
    const d = await t.phone();
    // what the picture reader makes of one: spaces inside numbers, no amounts, and one postage line gone
    const pic = alibaba.replace('Shipping Fee   -   1.00   -   10%   0.10   1.10   1.70\n', '').replace(/(10%   \d)\.(\d+)   [\d.]+   [\d.]+$/gm, '$1. $2').replace('Alibaba.com', 'Alibaba. com');
    t.yes('the made-up text has no amounts', pic.includes('10%   0. 25000000\n') && !pic.includes('19.04'));
    const got = await read(d, pic);
    t.same('the prices', got.items.map(x => x.slice(1)), [[2, 5.5], [4, 2.75], [1000, 0.01232]]);
    t.same('the postage and total', [got.ship, got.total], [3.3, 37.62]);
  },

  'A date written with dots isn’t read as an item': async t => {
    const d = await t.phone();
    for (const m of [v => '$' + v, v => v]) t.same('the receipt', await read(d, receipt(m, 'Date: 12.11.2026')), right);
  },
};
