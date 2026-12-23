// Backups: saved the way the phone and the website each do it, then restored through Settings.
const fs = require('fs');
const { fillUp } = require('./made-up');
const add = (d, c, r) => d.app(([c, r]) => put(c, r), [c, r]);
const file = text => ({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });

/* picks a file in Settings and answers the question it asks */
async function restore(d, text, { tick = false, no = false } = {}) {
  await d.app(() => openSettings('setBack'));
  await d.page.setInputFiles('#bFile', file(text));
  await d.page.locator('#rsGo').waitFor();
  const asked = await d.text('#dBody');
  if (tick) await d.page.check('#rsOld');
  await d.tap(no ? '#rsNo' : '#rsGo');
  await d.until(no ? 'it says nothing was changed' : 'it says the backup was restored', no => (no ? /Nothing was changed/ : /Backup restored|already here/).test($('#toastMsg').textContent), no);
  await d.closed('Restore');
  return asked;
}

module.exports = {
  'The phone’s weekly backup brings back every record and photo on an empty phone': async t => {
    const phone = await t.phone();
    await fillUp(phone);
    const mine = await phone.everything();
    await phone.app(() => autoBackup());
    const files = await phone.page.evaluate(() => window.phone.files), full = Object.keys(files).find(n => /auto-backup/.test(n)), small = Object.keys(files).find(n => /auto-records/.test(n));
    t.same('files saved', Object.keys(files).sort(), ['Workshop auto-backup 2026-12-02.json', 'Workshop auto-records 2026-12-02.json']);
    await phone.app(() => autoBackup());
    t.yes('it waits a week before the next one', await phone.app(() => Date.now() - S.settings.lastAuto < 60000));

    const empty = await t.phone({ fresh: true });
    await restore(empty, files[full]);
    await empty.reopen();
    t.sameRecords('the new phone', await empty.everything(), mine);

    const records = await t.phone({ fresh: true });
    await restore(records, files[small]);
    const noPhotos = o => Object.fromEntries(Object.entries(o).filter(([k]) => !/^(photos|picture) /.test(k)));
    t.sameRecords('a phone restored from the small backup', noPhotos(await records.everything()), noPhotos(mine));
  },

  'A backup downloaded on the computer restores on a phone': async t => {
    const computer = await t.computer();
    await fillUp(computer);
    await computer.app(() => openSettings('setBack'));
    const [down] = await Promise.all([computer.page.waitForEvent('download'), computer.tap('#bDl')]);
    const text = fs.readFileSync(await down.path(), 'utf8');
    const phone = await t.phone({ fresh: true });
    await restore(phone, text);
    await phone.reopen();
    t.sameRecords('the phone', await phone.everything(), await computer.everything());
  },

  'Restoring an old backup adds what’s missing and leaves newer changes alone, unless you say otherwise': async t => {
    const d = await t.phone();
    await add(d, 'stock', { id: 'ring', cat: 'jewel', kind: 'Ring', name: 'Opal ring', qty: 5, cost: 40, price: 110, unit: 'pcs', log: [{ d: '2026-11-01', q: 5, w: 'Added' }] });
    await add(d, 'customers', { id: 'c', name: 'Made-up Customer', phone: 'old number' });
    await add(d, 'customers', { id: 'gone', name: 'Deleted by mistake' });
    const old = await d.app(() => backupJSON());
    await d.page.waitForTimeout(20);
    await d.app(() => adjustStock({ ring: -2 }, 'Sale 1'));
    await d.app(() => put('customers', { ...byId('customers', 'c'), phone: 'new number' }));
    await d.app(() => remove('customers', 'gone'));
    const now = () => d.app(() => [byId('stock', 'ring').qty, byId('customers', 'c').phone, !!byId('customers', 'gone')]);
    await restore(d, old, { no: true });
    t.same('after Cancel', await now(), [3, 'new number', false]);
    const asked = await restore(d, old);
    t.yes('it asks first and says what will happen: ' + asked, /Restore|saved|record/.test(asked) && /changed here since/.test(asked));
    t.same('after restoring', await now(), [3, 'new number', true]);
    await restore(d, old, { tick: true });
    t.same('after ticking “change them back”', await now(), [5, 'old number', true]);
  },

  'A locked tax year doesn’t stop a restore partway': async t => {
    const d = await t.phone();
    await add(d, 'ledger', { id: 'l', type: 'out', date: '2025-08-01', amount: 20, cat: 'Other' });
    await add(d, 'consign', { id: 'z', item: 'x', name: 'Last kind of record', qty: 1, status: 'out' });
    const text = await d.app(() => backupJSON());
    await d.app(async () => { await remove('ledger', 'l'); await remove('consign', 'z'); await putSettings({ locked: ['2025-26'] }); });
    await restore(d, text);
    t.same('records back', await d.app(() => [S.ledger.length, S.consign.length]), [1, 1]);
  },

  'A backup from an older version still restores': async t => {
    // one plain block of JSON with the photos inside, no dates of change, and none of the newer kinds of record
    const old = JSON.stringify({ app: 'lapidary-workbench', stock: [{ id: 'a', cat: 'stone', name: 'Old opal', qty: 2, cost: 30 }], sales: [{ id: 'b', no: 7, date: '2025-03-01', paid: true, lines: [{ item: 'a', desc: 'Old opal', qty: 1, price: 90, cost: 30 }] }], settings: { name: 'Old Studio' }, photos: [{ id: 'p', ref: 'a', kind: 'Photo', data: 'data:image/jpeg;base64,AAEC' }] });
    const d = await t.phone({ fresh: true });
    await restore(d, old);
    await d.reopen();
    t.same('records and photo', await d.app(async () => [S.stock[0].name, S.stock[0].qty, S.sales[0].no, S.settings.name, (await getPhotos('a'))[0].data]), ['Old opal', 2, 7, 'Old Studio', 'data:image/jpeg;base64,AAEC']);
  },

  'A wrong or damaged file is turned down and changes nothing': async t => {
    const d = await t.phone();
    await add(d, 'customers', { id: 'c', name: 'Made-up Customer' });
    const before = await d.everything(), good = await d.app(() => backupJSON());
    for (const [what, text] of [['a file from something else', '{"hello":1}'], ['a file cut short', good.slice(0, good.length / 2)]]) {
      await d.app(() => { $('#toastMsg').textContent = ''; openSettings('setBack'); });
      await d.page.setInputFiles('#bFile', file(text));
      await d.until(what + ' is turned down', () => /not a backup/.test($('#toastMsg').textContent));
      t.sameRecords('after ' + what, await d.everything(), before);
      await d.app(() => dlg.close());
    }
  },
};
