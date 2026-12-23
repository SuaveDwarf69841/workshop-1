// Stock: what's added, bought, used and counted.
const add = (d, c, r) => d.app(([c, r]) => put(c, r), [c, r]);
const item = (id, o) => ({ id, cat: 'stone', kind: 'Faceted gem', name: id, qty: 1, unit: 'pcs', cost: 10, price: 0, comps: [], date: '2026-11-01', log: [{ d: '2026-11-01', q: o.qty ?? 1, w: 'Added' }], ...o });

module.exports = {
  'A new stone and its photo are kept, even if the app is closed straight after saving': async t => {
    const d = await t.phone();
    await d.app(() => stockEdit(null, 'stone', { kind: 'Faceted gem', unit: 'pcs' }));
    await d.fill('name', 'Test sapphire');
    await d.fill('qty', 2);
    await d.fill('cost', 110);
    const jpg = Buffer.from(await d.page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 60; c.getContext('2d').fillRect(5, 5, 40, 40); return c.toDataURL('image/jpeg').split(',')[1]; }), 'base64');
    await d.page.setInputFiles('#dlg input[data-kind=Photo]', { name: 'stone.jpg', mimeType: 'image/jpeg', buffer: jpg });
    await d.until('the photo is added', () => S.photos.length === 1);
    await d.tap('#dSave');
    await d.until('the stone is saved', () => S.stock.length === 1 && S.ledger.length === 1);
    await d.reopen();
    t.same('the stone', await d.app(() => S.stock.map(x => [x.name, x.qty, x.cost, x.sku])), [['Test sapphire', 2, 110, 'LW-0001']]);
    t.same('the purchase in Money', await d.app(() => S.ledger.map(x => [x.type, x.amount, x.gst, x.stockId === S.stock[0].id])), [['out', 220, true, true]]);
    t.same('the photo', await d.app(async () => (await getPhotos(S.stock[0].id)).map(p => p.data.startsWith('data:image/'))), [true]);
  },

  'A change made as the app is shut is still there next time': async t => {
    const d = await t.phone();
    await add(d, 'stock', item('ring', { qty: 5 }));
    await d.reopen();
    // no waiting: the app closes before it has finished writing
    await d.app(() => { adjustStock({ ring: -2 }, 'Used'); location.href = 'about:blank'; });
    await d.page.waitForURL('about:blank');
    await d.start();
    t.same('rings left', await d.qty('ring'), 3);
  },

  'Buying more adds to the count and averages the cost, and Undo takes it back off': async t => {
    const d = await t.phone();
    await add(d, 'stock', item('wire', { cat: 'metal', kind: 'Wire', unit: 'cm', qty: 4, cost: 10 }));
    await d.app(() => buyMore(byId('stock', 'wire')));
    await d.fill('q', 6);
    await d.fill('tot', 120);
    await d.tap('#dSave');
    await d.closed('the purchase');
    // 4 at $10 and 6 at $20
    t.same('count and cost each', await d.app(() => [byId('stock', 'wire').qty, byId('stock', 'wire').cost, S.ledger.map(l => l.amount)]), [10, 16, [120]]);
    await d.until('Undo is offered', () => !!$('#toast button'));
    await d.tap('#toast button');
    await d.until('the purchase is undone', () => !S.ledger.length && byId('stock', 'wire').qty === 4 && byId('stock', 'wire').cost === 10);
  },

  'Making jewellery takes the materials out of stock and works out the cost': async t => {
    const d = await t.phone();
    await add(d, 'stock', item('sheet', { cat: 'metal', kind: 'Sheet', unit: 'g', qty: 100, cost: 2.2 }));
    await add(d, 'stock', item('garnet', { qty: 3, cost: 50 }));
    await d.app(() => stockEdit(null, 'jewel'));
    await d.fill('name', 'Test pendant');
    await d.fill('labour', 1);
    for (const [id, n] of [['sheet', 10], ['garnet', 1]]) {
      await d.tap('#addComp');
      await d.tap(`#mpL [data-mp=${id}]`);
      await d.page.fill('#mpN', String(n));
      await d.tap('#mpAdd');
      await d.until(id + ' is on the list', n => $$('#comps .line').length === n, id === 'sheet' ? 1 : 2);
    }
    await d.tap('#dSave');
    await d.closed('the pendant');
    // 10 g at $2.20, a $50 garnet and an hour at $45
    t.same('cost, sheet left, garnets left', await d.app(() => [S.stock.find(x => x.name === 'Test pendant').cost, byId('stock', 'sheet').qty, byId('stock', 'garnet').qty]), [117, 90, 2]);
  },

  'Materials used on a job come out of stock, and go back if they’re taken off it': async t => {
    const d = await t.phone();
    await add(d, 'stock', item('sheet', { cat: 'metal', kind: 'Sheet', unit: 'g', qty: 6, cost: 11 }));
    await add(d, 'jobs', { id: 'j', kind: 'job', type: 'Repair', title: 'Mend ring', status: 'In progress', price: 330, comps: [] });
    await d.app(() => jobMat('j', byId('stock', 'sheet'), 4));
    t.same('left in stock, cost on the job', await d.app(() => [byId('stock', 'sheet').qty, jobCost(byId('jobs', 'j'))]), [2, 44]);
    await d.app(() => jobMat('j', { item: 'sheet' }, -4));
    t.same('put back', await d.app(() => [byId('stock', 'sheet').qty, jobCost(byId('jobs', 'j'))]), [6, 0]);
    // using more than there is stops at zero, and only what was really there comes back
    await d.app(() => jobMat('j', byId('stock', 'sheet'), 10));
    t.same('used 10 of 6', await d.qty('sheet'), 0);
    await d.app(() => jobMat('j', { item: 'sheet' }, -10));
    t.same('put back again', await d.qty('sheet'), 6);
  },

  'The 30 June count goes by when things were bought and sold, not when they were typed in': async t => {
    const d = await t.phone();
    await add(d, 'stock', item('early', { qty: 1, cost: 1000, date: '2026-05-10', log: [{ d: '2026-08-02', on: '2026-05-10', q: 1, w: 'Added' }] }));
    await add(d, 'stock', item('ring', { qty: 1, cost: 300, date: '2026-01-10', log: [{ d: '2026-01-10', q: 1, w: 'Added' }] }));
    const count = () => d.app(() => stockFigures('2025-26').close);
    t.same('stock at 30 June', await count(), 1300);
    const sold = on => d.app(on => adjustStock({ ring: -1 }, 'Sale 1', on), on);
    await sold('2026-06-28');
    t.same('after a sale dated 28 June', await count(), 1000);
    await d.app(() => adjustStock({ ring: 1 }, 'Sale 1 deleted', '2026-06-28'));
    await sold('2026-07-01');
    t.same('after a sale dated 1 July instead', await count(), 1300);
  },

  'Editing part of a batch after some have sold leaves the cost of each piece alone': async t => {
    const d = await t.phone();
    await add(d, 'stock', item('studs', { cat: 'jewel', kind: 'Earrings', qty: 3, autoCost: true, cost: 20, other: 100, log: [{ d: '2026-11-05', q: -2, w: 'Sale 3' }, { d: '2026-11-01', q: 5, w: 'Added' }] }));
    await d.app(() => stockEdit(byId('stock', 'studs')));
    await d.fill('name', 'Silver studs');
    await d.tap('#dSave');
    await d.closed('the studs');
    t.same('name, left, cost each', await d.app(() => (x => [x.name, x.qty, x.cost])(byId('stock', 'studs'))), ['Silver studs', 3, 20]);
  },
};
