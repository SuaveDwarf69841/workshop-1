// Does the app open, draw every screen, and still have your records after an update?
module.exports = {
  'Every screen opens without a fault, on a new phone and with the sample business': async t => {
    const d = await t.phone({ fresh: true });
    const screens = await d.app(() => Object.keys(RT));
    const look = async when => {
      for (const s of screens) {
        await d.go(s);
        const odd = await d.app(() => (document.querySelector('main').innerText.match(/.{0,40}(NaN|undefined|Infinity|\[object).{0,20}/) || [''])[0]);
        t.yes(`the ${s} screen (${when}) has no broken figures: "${odd}"`, !odd);
      }
    };
    await look('empty');
    await d.app(() => loadSample());
    await look('sample business');
  },

  'Records saved by an earlier version are all there after an update': async t => {
    // written straight into storage the way version 3.6 leaves it, without going through the app
    const recs = {
      'stock|a': { id: 'a', sku: 'LW-0001', cat: 'stone', kind: 'Faceted gem', name: 'Sapphire 1.2 ct', qty: 3, unit: 'pcs', cost: 110, price: 350, date: '2026-05-01', updated: 1777600000000, log: [{ d: '2026-05-01', q: 3, w: 'Added', t: '1777600000000.123456' }] },
      'sales|b': { id: 'b', no: 1001, date: '2026-11-11', customer: 'c', channel: 'Markets', gst: true, paid: true, pay: 'Card', lines: [{ item: '', desc: 'Ring', qty: 1, price: 220, cost: 80 }], updated: 1794360000000 },
      'customers|c': { id: 'c', name: 'Made-up Customer', phone: '0400 000 000', updated: 1794360000000 },
      'ledger|d': { id: 'd', type: 'out', date: '2026-11-01', amount: 55, cat: 'Silver & metals', desc: 'Sheet', gst: true, biz: 100, updated: 1793500000000 },
      'photos|p': { id: 'p', ref: 'a', kind: 'Photo', date: '2026-05-01', size: 27 },
    };
    const photo = { id: 'p', ref: 'a', kind: 'Photo', date: '2026-05-01', data: 'data:image/jpeg;base64,AAEC' };
    const d = await t.phone({ fresh: true, before: { arg: { recs, photo }, fn: async ({ recs, photo }) => {
      const open = (name, make) => new Promise((ok, no) => { const r = indexedDB.open(name, 2); r.onupgradeneeded = () => make(r.result); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const save = (db, stores, fn) => new Promise((ok, no) => { const x = db.transaction(stores, 'readwrite'); fn(x); x.oncomplete = () => { db.close(); ok(); }; x.onerror = () => no(x.error); });
      await save(await open('workshop-records', db => { db.createObjectStore('kv'); db.createObjectStore('recs'); }), ['kv', 'recs'], x => {
        x.objectStore('kv').put(2, 'fmt');
        x.objectStore('kv').put({ name: 'Old Studio', gstReg: true, gstAsk: 1, bank: 'BSB 000-000' }, 'settings');
        Object.entries(recs).forEach(([k, r], o) => x.objectStore('recs').put({ o, r }, k));
      });
      await save(await open('workshop-photos', db => db.createObjectStore('photos', { keyPath: 'id' }).createIndex('ref', 'ref')), ['photos'], x => x.objectStore('photos').put(photo));
      localStorage.setItem('lapi', '{"__idb":2}');
    } } });
    t.same('the records', await d.app(ks => ks.map(k => k.split('|')).map(([c, id]) => (S[c] || []).find(x => x.id === id)), Object.keys(recs)), Object.values(recs));
    t.same('the photo', await d.app(async () => (await getPhotos('a'))[0].data), photo.data);
    t.same('the settings', await d.app(() => [S.settings.name, S.settings.bank]), ['Old Studio', 'BSB 000-000']);
  },

  'Records from the earliest version, kept a different way, still move across': async t => {
    const old = { stock: [{ id: 'a', cat: 'jewel', name: 'Old ring', qty: 2, cost: 30, price: 90, updated: 1 }], sales: [{ id: 'b', no: 7, date: '2025-03-01', paid: true, lines: [{ item: 'a', desc: 'Old ring', qty: 1, price: 90, cost: 30 }], updated: 1 }], photos: [{ id: 'p', ref: 'a', kind: 'Photo', data: 'data:image/jpeg;base64,AAEC' }], settings: { name: 'Old Studio' } };
    const d = await t.phone({ fresh: true, before: { arg: old, fn: o => localStorage.setItem('lapi', JSON.stringify(o)) } });
    await d.until('the old photo moves across', () => S.photos.length === 1 && !S.photos[0].data);
    await d.reopen();
    t.same('the records', await d.app(() => [S.stock[0].name, S.stock[0].qty, S.sales[0].no, S.settings.name]), ['Old ring', 2, 7, 'Old Studio']);
    t.same('the photo', await d.app(async () => (await getPhotos('a')).map(p => p.data)), [old.photos[0].data]);
  },
};
