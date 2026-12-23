// Sync: a phone and a computer sharing a pretend server. The phone sends the way the Android app does,
// the computer the way the website does.
const { fillUp } = require('./made-up');
const add = (d, c, r) => d.app(([c, r]) => put(c, r), [c, r]);
const ring = qty => ({ id: 'ring', cat: 'jewel', kind: 'Ring', name: 'Opal ring', qty, unit: 'pcs', cost: 40, price: 110, comps: [], date: '2026-11-01', log: [{ d: '2026-11-01', q: qty, w: 'Added' }] });
const code = d => d.app(() => syncCfg.code);

/* turns sync on from the phone's settings window, and gives the code */
async function start(d) {
  await d.app(() => syncSetup());
  await d.tap('#syStart');
  await d.until('sync starts', () => !!(syncCfg && syncCfg.on && syncCfg.last && !syncCfg.err && !syncBusy));
  await d.app(() => dlg.close());
  return code(d);
}
/* joins another device by typing the code in */
async function join(d, c) {
  await d.app(() => syncJoinDlg());
  await d.page.fill('#syC', c.match(/.{4}/g).join('-').toLowerCase());
  await d.tap('#syGo');
  await d.until('the device joins', () => !!(syncCfg && syncCfg.on && syncCfg.last) && !dlg.open && !syncBusy);
  await d.sync();
}
/* a phone with these records, and a computer that has joined it */
async function pair(t, records = []) {
  const phone = await t.phone(), computer = await t.computer({ fresh: true });
  for (const [c, r] of records) await add(phone, c, r);
  await join(computer, await start(phone));
  await phone.sync();
  await computer.sync();
  return [phone, computer];
}
/* syncs each in turn until nobody has anything left to send or collect, as they do by themselves when left open */
async function settle(t, ...ds) {
  const [acct] = t.server.accounts.values();
  for (let i = 0; i < 6; i++) {
    for (const d of ds) await d.sync();
    const left = await Promise.all(ds.map(d => d.app(() => [Object.keys(syncDirty).length, syncCfg.since])));
    if (left.every(([n, since]) => !n && since === acct.seq)) return;
  }
  throw new Error('The devices never finished syncing');
}

module.exports = {
  'A second device that joins with the code gets every record, photo and setting, and the server can’t read them': async t => {
    const phone = await t.phone(), computer = await t.computer({ fresh: true });
    await fillUp(phone);
    await join(computer, await start(phone));
    const mine = await phone.everything();
    t.yes('there is plenty to compare: ' + Object.keys(mine).length, Object.keys(mine).length > 100);
    t.sameRecords('the computer after joining', await computer.everything(), mine);
    await computer.reopen();
    t.sameRecords('the computer after reopening', await computer.everything(), mine);
    // what was sent, as it is and with its wrapping taken off
    const sent = t.server.received.flatMap(b => [b, ...(JSON.parse(b).changes || [JSON.parse(b)]).map(c => Buffer.from(c.x || '', 'base64').toString())]).join('\n');
    const words = await phone.app(() => [S.settings.name, S.customers[0].name, S.stock[0].name, syncCfg.code, syncCfg.key]);
    t.same('names, codes or keys the server could read', words.filter(w => sent.includes(w)), []);
    await computer.app(() => syncCheck());
    t.same('differences found by “Check everything matches”', await computer.app(() => syncCfg.checkFixed), 0);
  },

  'Two devices selling the same piece before they sync both come off stock': async t => {
    const [phone, computer] = await pair(t, [['stock', ring(5)]]);
    for (const d of [phone, computer]) {
      await d.app(() => saleEdit(null, { lines: [lineFor(byId('stock', 'ring'), 1)] }));
      await d.tap('#salePay [data-pay=Cash]');
      await d.tap('#dSave');
      await d.closed('the sale');
    }
    await settle(t, phone, computer);
    t.same('rings left on each', [await phone.qty('ring'), await computer.qty('ring')], [3, 3]);
    const nos = await phone.app(() => S.sales.map(s => String(s.no)).sort());
    t.same('invoice numbers', [nos.length, new Set(nos).size], [2, 2]);
    t.sameRecords('both devices', await computer.everything(), await phone.everything());
  },

  'Changes, deletions and settings from both devices end up the same on both': async t => {
    const [phone, computer] = await pair(t, [['customers', { id: 'c', name: 'Made-up Customer', phone: '0400 000 000' }], ['ledger', { id: 'gone', type: 'out', date: '2026-11-02', amount: 10, cat: 'Other' }]]);
    await phone.app(() => putSettings({ bank: 'BSB 111-111' }));
    await computer.app(() => putSettings({ terms: 30 }));
    await phone.app(() => put('customers', { ...byId('customers', 'c'), phone: '0411 111 111' }));
    await phone.page.waitForTimeout(20);
    await computer.app(() => put('customers', { ...byId('customers', 'c'), email: 'later@example.com' })); // the later change wins
    await computer.app(() => remove('ledger', 'gone'));
    await settle(t, phone, computer);
    for (const [d, who] of [[phone, 'phone'], [computer, 'computer']]) {
      t.same('settings on the ' + who, await d.app(() => [S.settings.bank, S.settings.terms]), ['BSB 111-111', 30]);
      t.same('the contact’s email on the ' + who, await d.app(() => byId('customers', 'c').email), 'later@example.com');
      t.same('the deleted entry on the ' + who, await d.app(() => S.ledger.length), 0);
    }
    t.sameRecords('both devices', await computer.everything(), await phone.everything());
    t.yes('the version that was replaced can be put back from Undo', await phone.app(() => undoJ.some(g => g.kind === 'clash')) || await computer.app(() => undoJ.some(g => g.kind === 'clash')));
  },

  'Work done with no signal is kept, and sent when the signal comes back': async t => {
    const [phone, computer] = await pair(t, [['stock', ring(5)]]);
    phone.offline = true;
    await phone.app(() => adjustStock({ ring: -1 }, 'Sale 1'));
    await add(phone, 'customers', { id: 'n', name: 'Met at the market' });
    await phone.app(() => photoSave({ id: 'pic', ref: 'ring', kind: 'Photo', data: 'data:image/jpeg;base64,AAEC', date: '2026-12-02' }));
    await phone.app(() => syncNow());
    await phone.reopen();
    t.same('kept on the phone', await phone.app(() => [byId('stock', 'ring').qty, S.customers.length, ['stock|ring', 'customers|n', 'photos|pic'].filter(k => !syncDirty[k])]), [4, 1, []]);
    phone.offline = false;
    await settle(t, phone, computer);
    t.same('on the computer', await computer.app(async () => [byId('stock', 'ring').qty, S.customers.map(c => c.name), (await getPhotos('ring')).length]), [4, ['Met at the market'], 1]);
    t.same('left to send', await phone.app(() => Object.keys(syncDirty).length), 0);
  },

  'Something put back after being deleted stays put back on both devices': async t => {
    const [phone, computer] = await pair(t, [['stock', ring(1)]]);
    await phone.app(() => saleEdit(null, { lines: [lineFor(byId('stock', 'ring'), 1)] }));
    await phone.tap('#salePay [data-pay=Cash]');
    await phone.tap('#dSave');
    await phone.closed('the sale');
    await settle(t, phone, computer);
    await phone.app(() => { undoClose(); undoJ = []; });
    await phone.app(() => saleEdit(S.sales[0]));
    await phone.tap('#dDel');
    await phone.until('the sale is deleted', () => !S.sales.length && byId('stock', 'ring').qty === 1);
    await phone.app(() => undoClose());
    await settle(t, phone, computer);
    t.same('on the computer after deleting', await computer.app(() => [S.sales.length, byId('stock', 'ring').qty]), [0, 1]);
    await phone.app(() => undoDo(0));
    await settle(t, phone, computer);
    for (const d of [phone, computer]) t.same('sales and rings after Put back', await d.app(() => [S.sales.length, byId('stock', 'ring').qty]), [1, 0]);
  },

  'A photo that was still arriving when the app closed is fetched next time': async t => {
    const computer = await t.computer(), phone = await t.phone({ fresh: true });
    await add(computer, 'stock', ring(1));
    await computer.app(async () => { for (let i = 0; i < 4; i++) await photoSave({ id: 'pic' + i, ref: 'ring', kind: 'Photo', data: 'data:image/jpeg;base64,' + 'AAE'.repeat(i ? 1 : 200000) + i, date: '2026-12-02' }); });
    const c = await start(computer);
    const [acct] = t.server.accounts.values(), kept = new Map(acct.photos);
    acct.photos.delete('pic2'); // its picture never gets here before the app closes
    await join(phone, c);
    t.same('pictures here so far', await phone.app(async () => (await PDB.keys()).sort()), ['pic0', 'pic1', 'pic3']);
    kept.forEach((v, k) => acct.photos.set(k, v));
    await phone.reopen();
    await phone.sync();
    t.sameRecords('the phone after reopening', await phone.everything(), await computer.everything());
  },
};
