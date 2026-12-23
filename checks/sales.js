// Selling: the figures were worked out by hand, so a change that moves them shows up here.
const ring = { id: 'ring', cat: 'jewel', kind: 'Ring', name: 'Opal ring', qty: 5, unit: 'pcs', cost: 40, price: 110, comps: [], date: '2026-11-01', log: [{ d: '2026-11-01', q: 5, w: 'Added' }] };
const add = (d, c, r) => d.app(([c, r]) => put(c, r), [c, r]);
const pay = (d, how) => d.tap(`#salePay [data-pay="${how}"]`);
const sale = d => d.app(() => { const s = S.sales[S.sales.length - 1], c = saleCalc(s); return { no: String(s.no), total: c.total, gst: +c.gst.toFixed(2), profit: +c.profit.toFixed(2) }; });
const market = async d => { await add(d, 'events', { id: 'mk', name: 'Test Markets', date: '2026-12-02', fee: 0 }); await d.go('market'); await d.app(() => { mkEv = 'mk'; renderMarket(); }); };

module.exports = {
  'A sale from the form gets the total, GST, profit and stock right, and is kept': async t => {
    const d = await t.phone();
    await add(d, 'stock', ring);
    await d.go('sales');
    await d.app(() => saleEdit());
    await d.page.selectOption('#lines [data-f=item]', 'ring');
    await d.page.fill('#lines [data-f=qty]', '2');
    await d.fill('cust', 'Made-up Customer');
    await pay(d, 'Cash');
    const form = (await d.text('#saleTot')).replace(/\s+/g, ' ');
    t.yes('the form shows a total of $220.00, GST of $20.00 and a profit of $120.00: ' + form, /Total \$220\.00/.test(form) && /GST \$20\.00/.test(form) && /Profit \$120\.00/.test(form));
    await d.tap('#dSave');
    await d.closed('the sale');
    await d.reopen();
    t.same('the sale', await sale(d), { no: '1001', total: 220, gst: 20, profit: 120 });
    t.same('rings left', await d.qty('ring'), 3);
    t.same('the customer', await d.app(() => custName(S.sales[0].customer)), 'Made-up Customer');
    t.same('the next invoice number', await d.app(() => nextInv()), 1002);
    await d.app(() => saleView(S.sales[0]));
    const inv = (await d.text('#dBody')).replace(/\s+/g, ' ');
    t.yes('the invoice says Tax invoice, No. 1001, PAID and $220.00', ['Tax invoice', 'No. 1001', 'PAID', '$220.00'].every(x => inv.includes(x)));
  },

  'Changing, deleting and undoing a sale moves stock the right way': async t => {
    const d = await t.phone();
    await add(d, 'stock', ring);
    await d.app(() => saleEdit(null, { lines: [lineFor(byId('stock', 'ring'), 2)] }));
    await pay(d, 'Card');
    await d.tap('#dSave');
    await d.closed('the sale');
    t.same('rings left after selling 2', await d.qty('ring'), 3);
    await d.app(() => saleEdit(S.sales[0]));
    await d.page.fill('#lines [data-f=qty]', '3');
    await d.tap('#dSave');
    await d.closed('the sale');
    t.same('rings left after changing it to 3', await d.qty('ring'), 2);
    await d.app(() => saleEdit(S.sales[0]));
    await d.tap('#dDel');
    await d.until('the sale is deleted and its stock comes back', () => !S.sales.length && byId('stock', 'ring').qty === 5);
    await d.tap('#toast button');
    await d.until('Undo brings the sale back and takes the stock again', () => S.sales.length === 1 && byId('stock', 'ring').qty === 2);
    t.same('the stock history adds up', await d.app(() => byId('stock', 'ring').log.reduce((a, h) => a + h.q, 0)), 2);
  },

  'Selling more than you have asks first, and stock never goes below zero': async t => {
    const d = await t.phone();
    await add(d, 'stock', { ...ring, qty: 1, log: [{ d: '2026-11-01', q: 1, w: 'Added' }] });
    await d.app(() => saleEdit(null, { lines: [lineFor(byId('stock', 'ring'), 2)] }));
    await pay(d, 'Cash');
    await d.tap('#dSave');
    await d.tap('dialog.ask [data-a="1"]');
    await d.closed('the sale');
    t.same('rings left', await d.qty('ring'), 0);
    await d.app(() => saleEdit(S.sales[0]));
    await d.tap('#dDel');
    await d.until('only the one that was there comes back', () => byId('stock', 'ring').qty === 1);
  },

  'Refunds add up to the sale, put stock back, and can’t be given twice': async t => {
    const d = await t.phone();
    for (const id of ['a', 'b']) await add(d, 'stock', { ...ring, id, name: 'Ring ' + id, qty: 0, cost: 10, log: [] });
    // two $50 rings, $10 off, $12 postage: $102
    await add(d, 'sales', { id: 's', no: 20, date: '2026-12-01', gst: true, paid: true, pay: 'Card', ship: 12, lines: [{ item: 'a', desc: 'Ring a', qty: 1, price: 50, cost: 10 }, { item: 'b', desc: 'Ring b', qty: 1, price: 50, cost: 10 }, { item: '', desc: 'Discount', qty: 1, price: -10, cost: 0 }] });
    const refund = () => d.app(() => refundEdit(byId('sales', 's')));
    await refund();
    t.same('refund for everything', await d.text('#rfTot'), '$102.00');
    await d.page.uncheck('[data-ri="1"]');
    await d.page.uncheck('#rfShip');
    t.same('refund for one ring without postage', await d.text('#rfTot'), '$45.00');
    await d.tap('#dlg button[type=submit]');
    await d.closed('the refund');
    await refund();
    t.same('what is left to refund', await d.text('#rfTot'), '$57.00');
    await d.tap('#dlg button[type=submit]');
    await d.closed('the refund');
    t.same('sale less refunds', await d.app(() => +S.sales.reduce((a, s) => a + saleCalc(s).total, 0).toFixed(2)), 0);
    t.same('rings back in stock', [await d.qty('a'), await d.qty('b')], [1, 1]);
    await refund();
    t.same('a third refund opens', await d.app(() => dlg.open), false);
  },

  'A Market mode cash sale is recorded once, with its stock and takings': async t => {
    const d = await t.phone();
    await add(d, 'stock', ring);
    await market(d);
    await d.tap('#mkGrid [data-add=ring]');
    await d.tap('#mkGrid [data-add=ring]');
    await d.tap('#mkTog');
    await d.tap('#mkCash');
    await d.tap('#ctQ button');
    await d.tap('#dlg button[type=submit]');
    await d.until('the sale is recorded', () => S.sales.length && !cart.length);
    await d.reopen();
    t.same('sales', await d.app(() => S.sales.map(s => [s.pay, s.event, saleCalc(s).total, saleCalc(s).profit])), [['Cash', 'mk', 220, 120]]);
    t.same('rings left', await d.qty('ring'), 3);
    t.same('cash takings for the market', await d.app(() => evStats(byId('events', 'mk')).cash), 220);
  },

  'A Square card payment asks for the exact amount and is recorded once, or not at all if cancelled': async t => {
    const d = await t.phone({ settings: { sqOn: true, sqApp: 'sq0idp-made-up' } });
    await add(d, 'stock', { ...ring, price: 33.35 });
    await market(d);
    // just after opening, the app looks for a payment left unfinished last time. Let that go by, or it finds this one
    await d.app(() => new Promise(done => setTimeout(done, 1300)));
    for (let i = 0; i < 3; i++) await d.tap('#mkGrid [data-add=ring]');
    await d.tap('#mkTog');
    const answer = r => d.page.evaluate(r => { const c = phone.charges.at(-1); phone.square = JSON.stringify({ ...r, meta: c.meta }); window.squareResult(); window.squareResult(); }, r);
    await d.tap('#mkCard');
    t.same('cents sent to Square', await d.page.evaluate(() => phone.charges.map(c => c.cents)), [10005]);
    await answer({ ok: false, code: 'com.squareup.pos.ERROR_TRANSACTION_CANCELED' });
    t.same('after cancelling: sales, rings, items still in the sale', await d.app(() => [S.sales.length, byId('stock', 'ring').qty, cart.length]), [0, 5, 1]);
    await d.app(() => { sqBusy = 0; if (!$('#mkSale').classList.contains('open')) mkOpen(true); });
    await d.tap('#mkCard');
    await answer({ ok: true, server: 'made-up-payment' });
    await d.until('the payment is recorded', () => S.sales.length > 0 && !cart.length);
    t.same('after paying: sales, rings', await d.app(() => [S.sales.map(s => [s.pay, s.sqTx, +saleCalc(s).total.toFixed(2)]), byId('stock', 'ring').qty]), [[['Card', 'made-up-payment', 100.05]], 2]);
  },

  'A Square payment with no answer is never recorded without asking, and its items stay in the sale': async t => {
    const d = await t.phone({ settings: { sqOn: true, sqApp: 'sq0idp-made-up' } });
    await add(d, 'stock', ring);
    await market(d);
    await d.app(() => new Promise(done => setTimeout(done, 1300))); // as in the Square check above
    const asked = () => d.until('the app asks if the payment went through', () => dlg.open && !!$('#sqYes'));
    const now = () => d.app(() => [S.sales.length, byId('stock', 'ring').qty, cart.map(l => [l.item, l.qty])]);
    await d.tap('#mkGrid [data-add=ring]');
    await d.tap('#mkTog');
    await d.tap('#mkCard');
    // Android closed Square's screen before it answered
    await d.page.evaluate(() => { phone.square = JSON.stringify({ ok: false, code: 'NO_RESULT' }); window.squareResult(); });
    await asked();
    await d.app(() => dlg.close());
    t.same('no answer, question closed: sales, rings, items in the sale', await now(), [0, 5, [['ring', 1]]]);
    await d.app(() => { sqBusy = 0; sqCharge(); });
    await d.reopen(); // the app was closed before Square answered
    await asked();
    await d.app(() => dlg.close());
    t.same('app reopened, question closed: sales, rings, items in the sale', await now(), [0, 5, [['ring', 1]]]);
    await d.app(() => { sqBusy = 0; sqCharge(); });
    await d.reopen();
    await asked();
    await d.tap('#sqYes');
    await d.until('the sale is recorded', () => S.sales.length === 1 && !cart.length);
    t.same('after saying it went through: sales, rings, items in the sale', await now(), [1, 4, []]);
  },

  'With Square switched on but not set up, Card never records a sale without asking': async t => {
    const d = await t.phone({ settings: { sqOn: true, sqApp: '' } });
    await add(d, 'stock', ring);
    await market(d);
    await d.tap('#mkGrid [data-add=ring]');
    await d.tap('#mkTog');
    await d.tap('#mkCard');
    await d.until('the app says Square isn’t set up', () => dlg.open && !!$('#sqFixD'));
    t.same('after tapping Card: sales, rings, items in the sale', await d.app(() => [S.sales.length, byId('stock', 'ring').qty, cart.length]), [0, 5, 1]);
    await d.tap('#sqFixD');
    await d.until('Settings opens at Square', () => dlg.open && $('#sqState')?.offsetParent && $('#sqState').textContent.includes('Not finished'));
    await d.fill('sqApp', 'EAAA-not-an-application-id');
    await d.until('Settings says the ID is wrong', () => $('#sqState').textContent.includes('isn’t an Application ID'));
    await d.fill('sqApp', ' sq0idp-made-up ');
    await d.tap('#dlg button[type=submit]');
    await d.until('Card is ready for Square, with the piece still in the sale', () => !dlg.open && $('#mkCard').textContent === 'CardSquare' && cart.length === 1 && !$('#sqFix'));
    // someone with another card reader can still record what they took on it
    await d.app(() => putSettings({ sqApp: '' }));
    await d.app(() => { renderMarket(); $('#mkCard').click(); });
    await d.tap('#sqAnyway');
    await d.until('the card sale is recorded', () => S.sales.length === 1 && !cart.length);
    t.same('the sale: paid by, from Square', await d.app(() => S.sales.map(s => [s.pay, !!s.sqPaid])), [['Card', false]]);
    t.same('payments sent to Square', await d.page.evaluate(() => phone.charges.length), 0);
  },

  'New sale on a market day stays out of the market’s takings, and each keeps its own unfinished sale': async t => {
    const d = await t.phone({ settings: { sqOn: true, sqApp: 'sq0idp-made-up' } });
    await add(d, 'stock', ring);
    await market(d);
    await d.app(() => new Promise(done => setTimeout(done, 1300))); // as in the Square check above
    const inSale = () => d.app(() => cart.map(l => [l.item, l.qty]));
    const takings = () => d.app(() => { const e = evStats(byId('events', 'mk')); return [e.n, e.take]; });
    // one ring is rung up at the stall and left there
    await d.tap('#mkGrid [data-add=ring]');
    await d.go('sales');
    await d.tap('#addSale');
    await d.until('New sale opens', () => location.hash === '#sell' && $('#mkTitle').textContent === 'New sale');
    t.same('what New sale starts with', await inSale(), []);
    await d.tap('#mkGrid [data-add=ring]');
    await d.tap('#mkGrid [data-add=ring]');
    await d.tap('#mkTog');
    await d.tap('#mkCash');
    await d.tap('#ctQ button');
    await d.tap('#dlg button[type=submit]');
    await d.until('the cash sale is recorded', () => S.sales.length === 1 && !cart.length);
    await d.tap('#mkGrid [data-add=ring]');
    await d.tap('#mkTog');
    await d.tap('#mkCard');
    await d.page.evaluate(() => { phone.square = JSON.stringify({ ok: true, server: 'made-up-payment', meta: phone.charges.at(-1).meta }); window.squareResult(); });
    await d.until('the Square sale is recorded', () => S.sales.length === 2 && !cart.length);
    t.same('the market after two New sales: sales, takings', await takings(), [0, 0]);
    await d.go('market');
    t.same('what was left at the stall', await inSale(), [['ring', 1]]);
    await d.tap('#mkTog');
    await d.tap('#mkXfer');
    await d.until('the stall sale is recorded', () => S.sales.length === 3 && !cart.length);
    await d.reopen();
    t.same('the sales', await d.app(() => S.sales.sort((a, b) => a.no - b.no).map(s => [s.pay, s.channel, 'event' in s ? s.event : 'no market', saleCalc(s).total])),
      [['Cash', 'Individual sale', 'no market', 220], ['Card', 'Individual sale', 'no market', 110], ['Transfer', 'Markets', 'mk', 110]]);
    t.same('the market after its own sale: sales, takings', await takings(), [1, 110]);
    t.same('rings left', await d.qty('ring'), 1);
  },

  'Reports and BAS figures match sales, other income and bills': async t => {
    const d = await t.phone();
    await add(d, 'sales', { id: 's1', no: 1, date: '2026-11-11', gst: true, paid: true, lines: [{ item: '', desc: 'Ring', qty: 1, price: 220, cost: 0 }] });
    await add(d, 'sales', { id: 's2', no: 2, date: '2026-11-12', gst: true, paid: false, lines: [{ item: '', desc: 'Not paid yet', qty: 1, price: 1100, cost: 0 }] });
    await add(d, 'sales', { id: 's3', no: 3, date: '2026-09-30', gst: true, paid: true, lines: [{ item: '', desc: 'Last quarter', qty: 1, price: 330, cost: 0 }] });
    await add(d, 'ledger', { id: 'l1', type: 'in', date: '2026-11-10', amount: 110, cat: 'Classes', gst: true });
    await add(d, 'ledger', { id: 'l2', type: 'out', date: '2026-12-01', amount: 110, gst: true, biz: 50, cat: 'Phone & internet' });
    const figures = r => d.app(r => { const p = plData(periodRange(r)); return [p.g1, p.gstIn, p.gstOut, p.sales, p.oi, p.te, p.net].map(x => +x.toFixed(2)); }, r);
    // G1, GST collected, GST paid, sales, other income, expenses, profit
    t.same('this quarter, counting sales when paid', await figures('bq0'), [330, 30, 5, 200, 100, 50, 250]);
    t.same('last quarter', await figures('bq1'), [330, 30, 0, 300, 0, 0, 300]);
    await d.app(() => putSettings({ basis: 'accr' }));
    t.same('this quarter, counting sales when invoiced', await figures('bq0'), [1430, 130, 5, 1200, 100, 50, 1250]);
  },

  'A business not registered for GST never has GST taken out': async t => {
    const d = await t.phone({ settings: { gstReg: false } });
    await add(d, 'stock', { ...ring, cost: 110, price: 220 });
    await add(d, 'ledger', { id: 'l', type: 'out', date: '2026-11-01', amount: 550, gst: true, cat: 'Cut stones', stockId: 'ring' });
    await d.app(() => saleEdit(null, { lines: [lineFor(byId('stock', 'ring'), 1)] }));
    await pay(d, 'Cash');
    await d.tap('#dSave');
    await d.closed('the sale');
    t.same('the sale', await sale(d), { no: '1001', total: 220, gst: 0, profit: 110 });
    t.same('GST in the reports', await d.app(() => { const p = plData(periodRange('bq0')); return [p.gstIn, p.gstOut]; }), [0, 0]);
    await d.app(() => saleView(S.sales[0]));
    t.yes('the invoice isn’t called a tax invoice', !/tax invoice/i.test(await d.text('#dBody')));
  },

  'An old sale keeps its profit when the stock cost changes or a note is added': async t => {
    const d = await t.phone();
    await add(d, 'stock', { ...ring, cost: 50 });
    await add(d, 'sales', { id: 's', no: 9, date: '2026-08-01', gst: true, paid: true, pay: 'Cash', lines: [{ item: 'ring', desc: 'Opal ring', qty: 1, price: 110, cost: 20 }] });
    await d.app(() => saleEdit(S.sales[0]));
    await d.more();
    await d.fill('notes', 'Posted on Friday');
    await d.tap('#dSave');
    await d.closed('the sale');
    t.same('profit and note', await d.app(() => [saleCalc(S.sales[0]).profit, S.sales[0].notes]), [80, 'Posted on Friday']);
  },
};
