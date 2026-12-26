// Car trips: where each one started and ended, and that the distance counted for tax is right.
const add = (d, c, r) => d.app(([c, r]) => put(c, r), [c, r]);
const trip = d => d.app(() => { const t = S.trips[S.trips.length - 1]; return { from: t.from, to: t.to, km: t.km, ret: t.ret, counts: kmOf(t) }; });
const total = d => d.text('#tripTot');
const type = async (d, name, value) => { await d.fill(name, value); await d.page.locator(`#dform [name=${name}]`).blur(); };
const screen = async d => { await d.app(() => { txTab = 'trips'; }); await d.go('taxtime'); await d.app(() => renderTaxTime()); return (await d.text('#txBody')).replace(/\s+/g, ' '); };

module.exports = {
  'A return trip counts both ways, a one-way trip counts once, and the form says which': async t => {
    const d = await t.phone();
    await d.app(() => tripEdit());
    await type(d, 'purpose', 'Collect rough');
    await type(d, 'from', 'Home, Testville');
    await type(d, 'to', '1 Made-up Street');
    await type(d, 'km', '18.5');
    t.same('what the form says it counts', await total(d), 'Counts as 37 km: 18.5 km there and 18.5 km back.');
    await d.page.locator('#dform [name=ret]').uncheck();
    t.same('after unticking Return trip', await total(d), 'Counts as 18.5 km, one way.');
    await d.page.locator('#dform [name=ret]').check();
    await d.tap('#dSave');
    await d.closed('the trip');
    await d.reopen();
    t.same('the trip', await trip(d), { from: 'Home, Testville', to: '1 Made-up Street', km: 18.5, ret: true, counts: 37 });
    // a phone or website still on 3.8.4 only knows this one box
    t.same('what a device that hasn’t been updated shows', await d.app(() => S.trips[0].route), 'Home, Testville – 1 Made-up Street');
  },

  'Trips logged before there was a start and destination keep their distance, and can be filled in': async t => {
    const d = await t.phone();
    await add(d, 'trips', { id: 'a', date: '2026-11-01', purpose: 'Collect rough', route: 'Home – Testville', km: 18, ret: true });
    await add(d, 'trips', { id: 'b', date: '2026-11-02', purpose: 'Post office', route: '', km: 4, ret: false });
    const ends = r => d.app(r => { const e = tripEnds({ route: r }); return [e.from, e.to]; }, r);
    t.same('with a dash', await ends('Home – Testville'), ['Home', 'Testville']);
    t.same('with a hyphen', await ends('Home - Upper-Testville'), ['Home', 'Upper-Testville']);
    t.same('with an arrow', await ends('Home -> Testville'), ['Home', 'Testville']);
    t.same('with “to”', await ends('Home to Testville'), ['Home', 'Testville']);
    t.same('with one place', await ends('Testville'), ['', 'Testville']);
    const list = await screen(d);
    t.yes('the total is still 40 km: ' + list, /Business kilometres 40 km/i.test(list));
    t.yes('the one with no places is pointed out: ' + list, list.includes('1 trip doesn’t say where') && list.includes('no start or destination · one way'));
    await d.tap('#txBody [data-trip=b]');
    await type(d, 'from', 'Home');
    await type(d, 'to', 'Post office');
    await d.tap('#dSave');
    await d.closed('the trip');
    t.same('the filled-in trip', await d.app(() => { const { from, to, km, ret } = byId('trips', 'b'); return [from, to, km, ret]; }), ['Home', 'Post office', 4, false]);
    t.yes('nothing is pointed out now', !(await screen(d)).includes('say where'));
    // the other phone, not updated yet, changes it in the old box
    await d.app(() => put('trips', { ...byId('trips', 'b'), route: 'Home – Parcel depot' }));
    t.same('a change made in an earlier version is kept', await d.app(() => tripEnds(byId('trips', 'b')).to), 'Parcel depot');
  },

  'The distance is filled in from an earlier trip, and never left behind when the places change': async t => {
    const d = await t.phone();
    await add(d, 'trips', { id: 'a', date: '2026-11-01', purpose: 'Collect rough', from: 'Home', to: 'Testville', route: 'Home – Testville', km: 18, ret: true });
    await add(d, 'trips', { id: 'b', date: '2026-10-01', purpose: 'Kiln parts', from: 'Home', to: 'Sampleton', route: 'Home – Sampleton', km: 7, ret: true });
    const km = () => d.app(() => document.querySelector('#dform [name=km]').value);
    await d.app(() => tripEdit());
    await type(d, 'purpose', 'collect rough');
    t.same('from the same purpose', [await km(), await total(d)], ['18', 'Counts as 36 km: 18 km there and 18 km back.']);
    await type(d, 'to', 'Somewhere new');
    t.same('a new destination', [await km(), await total(d)], ['', 'Enter the distance one way. It’s doubled for the drive back.']);
    await type(d, 'to', 'Sampleton');
    t.same('a destination from another trip', await km(), '7');
    await type(d, 'km', '9');
    await type(d, 'to', 'Elsewhere');
    t.same('a distance typed in is left alone', await km(), '9');
  },

  'The drive to a market is logged in one tap, with where you went': async t => {
    const d = await t.phone();
    await add(d, 'events', { id: 'm1', name: 'Test Markets', date: '2026-11-02' });
    await add(d, 'events', { id: 'm2', name: 'Test Markets', date: '2026-12-02' });
    await add(d, 'trips', { id: 'a', date: '2026-11-02', purpose: 'Market: Test Markets', route: '', km: 22, ret: true, ev: 'm1' });
    const like = () => d.app(() => { const { from, to, km, ret } = tripLike(byId('events', 'm2')); return [from, to, km, ret]; });
    t.same('last time had no places, so the market is the destination', await like(), ['', 'Test Markets', 22, true]);
    await d.app(() => tripEdit(null, tripLike(byId('events', 'm2'))));
    await type(d, 'from', 'Home');
    await type(d, 'to', '1 Market Street');
    t.same('the distance stays when the market’s address is filled in', await total(d), 'Counts as 44 km: 22 km there and 22 km back.');
    await d.app(() => dlg.close());
    await d.app(() => put('trips', { ...byId('trips', 'a'), from: 'Home', to: 'Test Markets hall', route: 'Home – Test Markets hall' }));
    t.same('the same as last time', await like(), ['Home', 'Test Markets hall', 22, true]);
    await d.go('market');
    await d.app(() => mkResults(byId('events', 'm2')));
    await d.tap('#mrDrive');
    await d.until('the drive is logged', () => S.trips.length === 2);
    t.same('the drive', await trip(d), { from: 'Home', to: 'Test Markets hall', km: 22, ret: true, counts: 44 });
  },

  'The accountant’s spreadsheet and PDF show the start, destination, distance one way and total': async t => {
    const d = await t.phone();
    await add(d, 'trips', { id: 'a', date: '2026-11-01', purpose: 'Collect rough', from: 'Home, Testville', to: 'Rock shop', route: 'Home, Testville – Rock shop', km: 18, ret: true });
    await add(d, 'trips', { id: 'b', date: '2026-11-02', purpose: 'Post office', route: 'Studio – Post office', km: 4, ret: false });
    const sheet = await d.app(() => {
      const txt = new TextDecoder().decode(accountantBook(periodRange('fy0'), 'This year')), xml = txt.split('<?xml').find(x => x.includes('Business car trips'));
      return [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map(m => [...m[1].matchAll(/<c [^>]*?(?:\/>|>(.*?)<\/c>)/gs)].map(c => (c[1] || '').replace(/<f>.*?<\/f>/g, '').replace(/<[^>]+>/g, '')));
    });
    const at = sheet.findIndex(r => r.includes('Destination'));
    t.same('the spreadsheet’s headings', sheet[at], ['Date', 'Purpose', 'Start', 'Destination', 'Return trip', 'One way (km)', 'Total km']);
    t.same('its trips', sheet.slice(at + 1, at + 3).map(r => r.slice(1)), [['Collect rough', 'Home, Testville', 'Rock shop', 'Yes', '18', '36'], ['Post office', 'Studio', 'Post office', 'No', '4', '4']]);
    t.same('its total', [sheet[at + 3][0], sheet[at + 3][6]], ['Total', '40']);
    // stands in for the PDF maker, which comes from outside, and keeps the words it's given
    await d.context.route(/jspdf/, r => r.fulfill({ contentType: 'text/javascript', body: `(${() => {
      const out = window.pdfWords = [], p = new Proxy({}, { get: (_, k) => (k === 'splitTextToSize' ? s => [String(s)] : k === 'output' ? () => new ArrayBuffer(0) : k === 'text' ? s => { out.push(...[].concat(s)); } : k === 'then' ? undefined : () => p) });
      window.jspdf = { jsPDF: function () { return p; } };
    }})()` }));
    const words = await d.app(async () => { await taxPackPDF(periodRange('fy0'), 'This year'); return window.pdfWords; });
    const h = words.indexOf('Car trips');
    t.same('the PDF', words.slice(h + 1, h + 22).filter((w, i) => i % 7), ['Purpose', 'Start', 'Destination', 'Return trip', 'One way (km)', 'Total km', 'Collect rough', 'Home, Testville', 'Rock shop', 'Yes', '18', '36', 'Post office', 'Studio', 'Post office', 'No', '4', '4']);
  },
};
