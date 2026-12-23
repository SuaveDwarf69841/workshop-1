// A made-up business with something in every part of the app, used by the sync and backup checks.
// It starts from the app's own sample data, so new kinds of record join in as the app grows.
exports.fillUp = device => device.app(async () => {
  const d = JSON.parse(JSON.stringify(sampleData()).replaceAll('demo-', 'made-'));
  // every kind of record the app keeps gets at least one, even kinds the sample data doesn't have yet
  for (const c of Object.keys(S)) if (Array.isArray(S[c]) && c !== 'photos' && !(d[c] || []).length) d[c] = [{ id: 'made-' + c, name: 'Made-up ' + c, date: '2026-11-02', amount: 12.5 }];
  let n = 0;
  for (const [c, list] of Object.entries(d)) for (const r of list) { await put(c, r); n++; }
  // more photos than the app handles in one batch, and one big enough that it has to be sent and saved in pieces
  const pic = (i, size) => 'data:image/jpeg;base64,' + btoa(Array.from({ length: size }, (_, k) => String.fromCharCode((k * 7 + i * 31) % 256)).join(''));
  const refs = S.stock.slice(0, 20).map(x => x.id);
  for (let i = 0; i < 45; i++) await photoSave({ id: 'made-photo-' + i, ref: refs[i % refs.length], kind: i % 3 ? 'Photo' : 'Receipt', data: pic(i, i ? 1500 : 900000), date: '2026-11-0' + (1 + (i % 9)) });
  await putSettings({ bank: 'BSB 000-000, account 12345678', abn: '51 824 753 556', footer: 'Thanks “so” much – café ☕ 💎' });
  // jobs the app does by itself a second or two after opening: do them now, so nothing changes halfway through a check
  areaFixed = false;
  await fixAreas();
  repT = 0;
  await runRepeats();
  return n;
});
